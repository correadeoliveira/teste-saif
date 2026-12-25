import type { createCalibration } from "./calibration";
import type { Recording } from "./motionReference";
import { WINDOW_MS } from "./types";

export type Recorder = {
    status(): Promise<"authorized" | "undetermined" | "denied" | "unavailable">;
    record(): Promise<boolean>;
    read(from: number, to: number): Promise<number[][] | null>;
};
type Host = {
    recorder: Recorder;
    requestPermission(): Promise<void>;
    schedule(enabled: boolean): Promise<void>;
};
type State = {
    status: "unsupported" | "off" | "unavailable" | "denied" | "requesting" | "enabled" | "error";
    until: number;
    accepted: number;
    pending: boolean;
    deferred: boolean;
};
const HOUR = 3_600_000;
const DURATION = 12 * HOUR;
const DELAY = 180_000;
const PAGE = 15 * 60_000;
const INITIAL: State = { status: "off", until: 0, accepted: 0, pending: false, deferred: false };

export function createMotionHistory(calibration: ReturnType<typeof createCalibration>, host: Host | null,
    now = Date.now) {
    let state: State = host ? INITIAL : { ...INITIAL, status: "unsupported" };
    const listeners = new Set<() => void>();
    let version = 0;
    let queue = Promise.resolve(true);
    let active = false;
    // Only undelivered tails of closed background intervals are kept in RAM.
    // Never store an application usage timeline. On termination a late tail
    // can be lost, but a foreground window must not count twice.
    const tails: { from: number; to: number }[] = [];

    function publish(changes: Partial<State>) {
        state = { ...state, ...changes };
        listeners.forEach((listener) => listener());
    }

    function serial(work: (valid: () => boolean) => Promise<void>) {
        if (!host) return Promise.resolve(true);
        const id = version;
        const valid = () => version === id;
        queue = queue.then(async () => {
            if (!valid()) return true;
            try {
                await calibration.initialize();
                if (valid()) await work(valid);
                return true;
            } catch {
                if (valid()) publish({ status: "error" });
                return false;
            }
        });
        return queue;
    }

    async function schedule(enabled: boolean) {
        try {
            await host!.schedule(enabled);
            publish({ deferred: false });
        } catch {
            // A scheduler failure still allows processing on the next launch.
            publish({ deferred: enabled });
        }
    }

    async function stop(status: State["status"]) {
        tails.length = 0;
        if (calibration.getSnapshot().recording) await calibration.checkpoint(undefined);
        await schedule(false);
        publish({ ...INITIAL, status });
    }

    async function renew(valid: () => boolean) {
        const start = now();
        if (!valid() || !calibration.getSnapshot().remember) return;
        if (!await host!.recorder.record()) throw Error("recording_unavailable");
        if (!valid()) return;
        const until = start + DURATION;
        await calibration.checkpoint({ cursor: start, until });
        if (valid()) publish({ status: "enabled", until });
    }

    function setEnabled(on: boolean) {
        ++version; // Invalidate reads before waiting for native work to finish.
        return serial(async (valid) => {
            if (!on) return stop("off");
            const summary = calibration.getSnapshot();
            if (!summary.remember || summary.saving || summary.recording) return;
            publish({ status: "requesting" });
            let status = await host!.recorder.status();
            if (status === "undetermined" && valid()) {
                await host!.requestPermission();
                status = await host!.recorder.status();
            }
            if (!valid()) return;
            if (status !== "authorized") return stop(status === "unavailable" ? status : "denied");
            await renew(valid);
            if (valid() && calibration.getSnapshot().recording) await schedule(true);
        });
    }

    // The time range is (from, to]. Swift processes at most 15 min off the UI
    // thread per call. No raw axes, dates or gyro placeholders cross the bridge.
    async function consume(range: { from: number; to: number }, recording: Recording,
        valid: () => boolean, durable: boolean) {
        while (valid() && range.to - range.from >= WINDOW_MS) {
            const end = Math.min(range.to, range.from + PAGE);
            const rows = await host!.recorder.read(range.from, end);
            if (!valid() || !calibration.getSnapshot().recording) return;
            if (!rows || rows.length > Math.ceil((end - range.from) / 1900)) throw Error("history_unavailable");
            const checkpoint = durable ? { ...recording, cursor: end } : recording;
            const accepted = await calibration.checkpoint(checkpoint, rows);
            range.from = end;
            if (valid()) publish({ accepted: state.accepted + accepted });
        }
    }

    function synchronize(event: "enter" | "leave" | "timer" | "worker", hasTime = () => true) {
        const at = now();
        return serial(async (currentVersion) => {
            const valid = () => currentVersion() && hasTime();
            if (!valid()) return;
            const summary = calibration.getSnapshot();
            if (!summary.recording || !summary.remember) {
                if (summary.error) throw Error("storage_unavailable");
                if (event === "worker" || state.until) await stop("off");
                return;
            }
            const recording = summary.recording;
            // A Motion & Fitness prompt itself can trigger inactive/active
            // callbacks before the asynchronous request has finished.
            if (recording.cursor > now() || recording.until > now() + DURATION) return stop("error");
            if (at < recording.cursor) return;
            if (event === "leave") {
                await calibration.checkpoint({ ...recording, cursor: Math.min(recording.until, at) });
                return;
            }
            if (event === "worker" && active) return;
            const permission = await host!.recorder.status();
            if (!valid()) return;
            if (permission !== "authorized") return stop(permission === "unavailable" ? permission : "denied");
            const safeEnd = at - DELAY;
            if (event === "enter" || event === "worker") {
                const to = Math.min(recording.until, at);
                const range = { from: Math.max(recording.cursor, at - 72 * HOUR), to: Math.min(to, safeEnd) };
                try {
                    await consume(range, recording, valid, true);
                } catch (error) {
                    // Don't include the following foreground session in a retry.
                    // A worker can retry from the last committed checkpoint.
                    if (event === "enter" && valid()) {
                        tails.push({ from: range.from, to });
                        await calibration.checkpoint({ ...recording, cursor: to });
                        publish({ pending: true });
                    }
                    throw error;
                }
                if (!valid()) return;
                if (event === "enter") {
                    if (to - range.from >= WINDOW_MS) tails.push({ from: range.from, to });
                    await calibration.checkpoint({ ...recording, cursor: to });
                }
            }
            // A complete tail becomes readable three minutes after returning.
            while (valid() && tails.length && tails[0].to <= safeEnd) {
                const current = calibration.getSnapshot().recording;
                if (!current) return;
                tails[0].from = Math.max(tails[0].from, at - 72 * HOUR);
                await consume(tails[0], current, valid, false);
                if (valid()) tails.shift();
            }
            if (!valid()) return;
            const latest = calibration.getSnapshot().recording;
            if (!latest) return;
            publish({ status: "enabled", until: latest.until, pending: tails.length > 0 });
            if (latest.until - at <= 4 * HOUR) {
                // Preserve the pending portion of the previous request on renewal.
                if (event === "worker" && latest.cursor < latest.until && latest.until > safeEnd) {
                    tails.push({ from: latest.cursor, to: Math.min(at, latest.until) });
                    publish({ pending: true });
                }
                await renew(valid);
            }
            if (valid() && event === "enter") await schedule(true);
        });
    }

    return {
        getSnapshot: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        setEnabled,
        setForeground(value: boolean) {
            if (active === value) return queue;
            active = value;
            return synchronize(value ? "enter" : "leave");
        },
        refresh: () => active ? synchronize("timer") : queue,
        runWorker: (hasTime?: () => boolean) => synchronize("worker", hasTime),
    };
}
