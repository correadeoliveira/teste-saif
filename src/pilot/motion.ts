import {
    addObservation, observations, type Activity, type MotionProfile,
} from "../../mobile/src/services/motionReference";
import { TARGET_HZ, UPDATE_INTERVAL_MS, WINDOW_MS, type ImuSample } from "../../mobile/src/services/types";

type Reading = {
    timeStamp: number;
    accelerationIncludingGravity: { x: number | null; y: number | null; z: number | null } | null;
    rotationRate?: { alpha: number | null; beta: number | null; gamma: number | null } | null;
};

export type Signal = { hz: number; count: number; activity: Activity; accepted: boolean };
const radians = Math.PI / 180;
const minInterval = 1000 / (TARGET_HZ * 2);

function sample(event: Reading): ImuSample | null {
    const a = event.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null ||
        ![a.x, a.y, a.z].every(Number.isFinite) || Math.hypot(a.x, a.y, a.z) === 0) return null;
    const row: ImuSample = {
        t: event.timeStamp, clock: "monotonic", ax: a.x, ay: a.y, az: a.z,
        gx: 0, gy: 0, gz: 0, gyro_age_ms: null,
    };
    const r = event.rotationRate;
    if (r && r.alpha !== null && r.beta !== null && r.gamma !== null &&
        [r.alpha, r.beta, r.gamma].every(Number.isFinite)) {
        row.gx = r.beta * radians;
        row.gy = r.gamma * radians;
        row.gz = r.alpha * radians;
        row.gyro_age_ms = 0;
    }
    return row;
}

/** One session, at most 200 readings. Reuse native resampling, quality gates and calibration. */
export function createMotionReader() {
    let samples: ImuSample[] = [];
    let next = 0;
    return {
        clear() {
            samples = [];
            next = 0;
        },
        push(event: Reading, profile: MotionProfile): { signal: Signal; profile?: MotionProfile } | null {
            const t = event.timeStamp;
            if (!Number.isFinite(t) || t < next || t > Number.MAX_SAFE_INTEGER - WINDOW_MS) return null;
            const row = sample(event);
            if (!row) return null;
            next = t + minInterval;
            samples.push(row);
            const start = samples[0].t;
            const span = t - start;
            // 100 samples at 50 Hz cover [0, 1980] ms. Never reuse a partial
            // window or interpolate across a gap that the native logic rejects.
            if (span < WINDOW_MS - UPDATE_INTERVAL_MS) return null;
            next = Math.max(next, start + WINDOW_MS);
            const batch = samples;
            samples = [];
            const [frame] = observations(batch);
            if (!frame?.usable) return null;
            const copy: MotionProfile = {
                version: 1,
                still: profile.still.map(row => row.slice()),
                moving: profile.moving.map(row => row.slice()),
            };
            const accepted = addObservation(copy, frame);
            const count = batch.length;
            const hz = Math.round(1000 * (count - 1) / span);
            const signal = { hz, count, activity: frame.activity, accepted };
            return accepted ? { signal, profile: copy } : { signal };
        },
    };
}
