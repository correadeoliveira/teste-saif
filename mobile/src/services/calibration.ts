import {
    addObservation, compareToProfile, emptyProfile, fromMetrics, observations, progress, readProfile,
    type PersonalResult, type Recording,
} from "./motionReference";
import type { ImuSample } from "./types";

export type CalibrationStorage = {
    read: () => Promise<string | null>;
    put: (value: string) => Promise<void>;
    disable: () => Promise<void>;
};

export function createCalibration(storage?: CalibrationStorage, wallClock = Date.now) {
    let profile = emptyProfile();
    let lastEnd = -Infinity;
    let pending = 0;
    let saving = false;
    let remember = false;
    let error: string | null = null;
    let initialized: Promise<void> | undefined;
    let queue = Promise.resolve();
    const listeners = new Set<() => void>();
    const status = () => ({ ...progress(profile), recording: profile.recording, remember, saving, error });
    let snapshot = status();
    function publish() {
        snapshot = status();
        listeners.forEach((listener) => listener());
    }
    function initialize() {
        return initialized ??= (async () => {
            if (!storage) return;
            try {
                const raw = await storage.read();
                if (raw !== null && raw !== "off") profile = readProfile(raw);
                remember = raw !== "off";
            } catch {
                error = "Não foi possível ler o resumo. A análise continua na memória.";
                // A headless iOS task can start while the Keychain is locked.
                initialized = undefined;
            }
            publish();
        })();
    }

    // Serialize changes so a pending checkpoint cannot resurrect an erased profile.
    function enqueue(task: () => Promise<void>, failure: string) {
        queue = queue.then(task).then(() => { error = null; }, () => { error = failure; }).finally(publish);
        return queue;
    }

    function flush() {
        if (!remember || !storage || saving || !pending) return queue;
        const data = JSON.stringify(profile);
        pending = 0;
        return enqueue(async () => {
            try { await storage.put(data); }
            catch (cause) { pending++; throw cause; }
        }, "Não foi possível atualizar o resumo neste aparelho.");
    }

    async function setRemember(enabled: boolean) {
        if (!storage || saving) return;
        saving = true;
        publish();
        await initialize();
        await enqueue(async () => {
            if (enabled) await storage.put(JSON.stringify(profile));
            else await storage.disable();
            if (!enabled) delete profile.recording;
            remember = enabled;
            pending = 0;
        }, enabled ? "Não foi possível guardar o resumo." : "Não foi possível apagar o resumo. Tente novamente.");
        saving = false;
        publish();
    }

    return {
        initialize, flush, setRemember,
        // One serialized Keychain write commits both progress and the watermark.
        // Historical windows never enter the live trace or manual capture buffer.
        async checkpoint(recording: Recording | undefined, features: number[][] = []) {
            if (!remember || saving || !storage) return 0;
            let accepted = 0;
            if (recording) {
                for (const metrics of features) {
                    const frame = fromMetrics(metrics);
                    if (frame && addObservation(profile, frame)) accepted++;
                }
                profile.recording = { ...recording,
                    cursor: Math.max(profile.recording?.cursor ?? 0, recording.cursor) };
            } else {
                delete profile.recording;
            }
            pending++;
            publish();
            await flush();
            return accepted;
        },
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        getSnapshot: () => snapshot,
        beginSegment() { lastEnd = -Infinity; },
        async reset() {
            await initialize();
            if (saving) return;
            profile = emptyProfile();
            pending = 0;
            lastEnd = -Infinity;
            publish();
            await setRemember(false);
        },
        compare: (samples: ImuSample[]) => compareToProfile(profile, observations(samples)),
        analyze(samples: ImuSample[]): PersonalResult {
            const frames = observations(samples);
            // Compare before observing. Overlapping windows are useful for
            // the live readout, but count each time interval at most once.
            const result = compareToProfile(profile, frames);
            for (const frame of frames) {
                if (frame.from <= lastEnd) continue;
                lastEnd = frame.to;
                if (!addObservation(profile, frame)) continue;
                // A cold launch must not import a frame already counted live.
                if (profile.recording) {
                    const { until, cursor } = profile.recording;
                    profile.recording = { until, cursor: Math.max(cursor, Math.min(wallClock(), until)) };
                }
                if (remember) pending++;
                publish();
                if (pending >= 5) void flush();
            }
            return result;
        },
    };
}
