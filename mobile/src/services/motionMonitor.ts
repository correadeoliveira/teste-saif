import { maxSampleGapMs, summarizeImuCapture } from "./imuQuality";
import { createCalibration, type CalibrationStorage } from "./calibration";
import type { PersonalResult } from "./motionReference";
import { DEFAULT_CAPTURE_MS, MIN_WINDOW_COVERAGE, STANDARD_GRAVITY, TARGET_HZ, type CaptureQuality, type ImuSample } from "./types";

type Source = {
    storage?: CalibrationStorage;
    available: () => Promise<{ accel: boolean; gyro: boolean }>;
    start: (receive: (sample: ImuSample) => void, gyro: boolean) => () => void;
};
type State = "inactive" | "paused" | "starting" | "live" | "silent" | "unavailable";
export type MotionSnapshot = {
    state: State;
    count: number;
    quality?: CaptureQuality;
    result?: PersonalResult;
    decisions?: { expected: number; atypical: number };
    trace?: number[];
    canSave?: boolean;
};

const ANALYSIS_MS = 4000;
const STALE_MS = 1500;
const MAX_SAMPLES = 2 * TARGET_HZ * DEFAULT_CAPTURE_MS / 1000;

function relative(samples: ImuSample[]): ImuSample[] {
    const first = samples[0];
    return samples.map((s) => ({
        ...s, t: s.t - first.t,
        seq: s.seq === undefined ? undefined : s.seq - (first.seq ?? 0),
        delivery_ms: s.delivery_ms === undefined ? undefined : s.delivery_ms - (first.delivery_ms ?? 0),
    }));
}

// Peak deviation from gravity per 200 ms, oldest to newest.
function motionTrace(samples: ImuSample[]): number[] {
    const bins = new Array<number>(20).fill(0);
    const end = samples.at(-1)!.t;
    for (const s of samples) {
        const i = bins.length - 1 - Math.floor((end - s.t) * bins.length / ANALYSIS_MS);
        if (i >= 0) bins[i] = Math.max(bins[i], Math.abs(Math.hypot(s.ax, s.ay, s.az) - STANDARD_GRAVITY));
    }
    return bins;
}

export function createMotionMonitor(source: Source, now = () => performance.now()) {
    const calibration = createCalibration(source.storage);
    const listeners = new Set<() => void>();
    let snapshot: MotionSnapshot = { state: "inactive", count: 0 };
    let foreground = false;
    let enabled = true;
    let generation = 0;
    let release: (() => void) | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let samples: ImuSample[] = [];
    let count = 0;
    let analyzedCount = 0;
    let decisions = { expected: 0, atypical: 0 };
    let lastReceived = -Infinity;

    function publish(next: MotionSnapshot) {
        snapshot = next;
        listeners.forEach((fn) => fn());
    }

    function ready() {
        return samples.length >= MIN_WINDOW_COVERAGE * TARGET_HZ * DEFAULT_CAPTURE_MS / 1000
            && samples.at(-1)!.t - samples[0].t >= DEFAULT_CAPTURE_MS - maxSampleGapMs(TARGET_HZ)
            && now() - lastReceived < STALE_MS;
    }

    function tick() {
        if (now() - lastReceived >= STALE_MS) {
            samples = [];
            if (snapshot.state !== "silent") publish({ state: "silent", count });
            return;
        }
        if (!samples.length || analyzedCount === count) return;
        analyzedCount = count;
        const end = samples.at(-1)!.t;
        const active = samples.filter((s) => end - s.t < ANALYSIS_MS);
        const recent = relative(active);
        const result = calibration.analyze(active);
        if ("score" in result) {
            decisions = { ...decisions, [result.status]: decisions[result.status] + 1 };
        }
        publish({
            state: "live", count, canSave: ready(), trace: motionTrace(recent),
            quality: summarizeImuCapture(recent, TARGET_HZ), result, decisions,
        });
    }

    function receive(sample: ImuSample) {
        const previous = samples.at(-1);
        // A decision must never straddle a clock change, suspension or missing segment.
        if (previous && (previous.clock !== sample.clock || sample.t < previous.t
            || sample.t - previous.t > maxSampleGapMs(TARGET_HZ) + 1e-6
            || now() - lastReceived >= STALE_MS)) samples = [];
        if (!samples.length) calibration.beginSegment();
        lastReceived = now();
        if (samples.at(-1)?.t === sample.t) samples.pop();
        samples.push(sample);
        count++;
        while (samples.length > MAX_SAMPLES || sample.t - samples[0].t >= DEFAULT_CAPTURE_MS) samples.shift();
    }

    async function reconcile() {
        const id = ++generation;
        clearInterval(timer);
        release?.();
        release = undefined;
        samples = [];
        count = 0;
        analyzedCount = 0;
        decisions = { expected: 0, atypical: 0 };
        lastReceived = -Infinity;
        if (!foreground || !enabled) {
            void calibration.flush();
            publish({ state: enabled ? "inactive" : "paused", count });
            return;
        }
        publish({ state: "starting", count });
        try {
            const [{ accel, gyro }] = await Promise.all([source.available(), calibration.initialize()]);
            if (id !== generation) return;
            if (!accel) {
                publish({ state: "unavailable", count });
                return;
            }
            lastReceived = now();
            release = source.start((sample) => { if (id === generation) receive(sample); }, gyro);
            timer = setInterval(tick, 1000);
        } catch {
            if (id === generation) publish({ state: "unavailable", count });
        }
    }

    return {
        calibration,
        async resetReference() {
            samples = [];
            decisions = { expected: 0, atypical: 0 };
            count = analyzedCount = 0;
            publish({ state: snapshot.state === "live" ? "starting" : snapshot.state, count });
            await calibration.reset();
        },
        getSnapshot: () => snapshot,
        subscribe(fn: () => void) {
            listeners.add(fn);
            return () => { listeners.delete(fn); };
        },
        setForeground(active: boolean) {
            if (foreground === active) return;
            foreground = active;
            return reconcile();
        },
        setEnabled(on: boolean) {
            enabled = on;
            return reconcile();
        },
        // Only an explicit save can take raw samples out of the rolling buffer.
        capture() {
            return ready() ? relative(samples) : null;
        },
    };
}
