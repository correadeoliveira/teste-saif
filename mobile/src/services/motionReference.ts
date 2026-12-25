import { windowSamples } from "./features";
import { motionFeatures } from "./motion";
import { percentile } from "./imuQuality";
import { TARGET_HZ, WINDOW_MS, type ImuSample } from "./types";

// Descriptive calibration only. The model artifact and its parameters are
// never fitted or modified here. No samples or their order go into a profile.
export const MIN_OBSERVATIONS = 15;
const MAX_OBSERVATIONS = 240;
const BINS = 20;
const METRICS = 5;
const contexts = ["still", "moving"] as const;
export type Activity = typeof contexts[number];
type Distribution = number[][];
// One import watermark and one system request deadline, never a list of sessions.
export type Recording = { cursor: number; until: number };
export type MotionProfile = { version: 1; still: Distribution; moving: Distribution; recording?: Recording };
export type Observation = {
    from: number; to: number; activity: Activity; bins: number[]; usable: boolean;
};
export type PersonalResult =
    | { status: "insufficient_signal"; n_windows: number }
    | { status: "calibrating"; activity: Activity; n_windows: number }
    | { status: "expected" | "atypical"; activity: Activity; score: number; n_windows: number };

const total = (row: number[]) => row.reduce((sum, n) => sum + n, 0);
const empty = () => Array.from({ length: METRICS }, () => Array<number>(BINS).fill(0));

export function emptyProfile(): MotionProfile {
    return { version: 1, still: empty(), moving: empty() };
}

export function readProfile(raw: string): MotionProfile {
    const value = JSON.parse(raw);
    const profile = emptyProfile();
    if (value?.version !== 1) throw Error("profile_version");
    for (const key of contexts) {
        const rows = value[key];
        if (!Array.isArray(rows) || rows.length !== METRICS || !rows.every((row) =>
            Array.isArray(row) && row.length === BINS && row.every((n) => Number.isInteger(n) && n >= 0)
            && total(row) <= MAX_OBSERVATIONS)) throw Error("invalid_distribution");
        const n = total(rows[0]);
        if (!rows.every((row, i) => i === METRICS - 1 ? total(row) <= n : total(row) === n)) {
            throw Error("invalid_counts");
        }
        profile[key] = rows;
    }
    const r = value.recording;
    if (r && Number.isSafeInteger(r.cursor) && Number.isSafeInteger(r.until)
        && r.cursor > 0 && r.cursor <= r.until && r.until - r.cursor <= 43_200_000) {
        profile.recording = { cursor: r.cursor, until: r.until };
    }
    return profile;
}

export function progress(profile: MotionProfile) {
    return { still: total(profile.still[0]), moving: total(profile.moving[0]) };
}

function logBin(value: number, resolution: number) {
    return Math.min(BINS - 1, Math.floor(Math.log1p(value / resolution) / Math.log(1.35)));
}

export function observations(samples: ImuSample[]): Observation[] {
    if (samples.some((s) => s.clock === "synthetic")) return [];
    const frames = windowSamples(samples);
    const out: Observation[] = [];
    for (const frame of frames) {
        const [mean, deviation, , energy, jerk, periodicity, gyro] = motionFeatures(frame, TARGET_HZ);
        const observation = fromMetrics([mean, deviation, energy, jerk, periodicity], gyro);
        if (observation) out.push({ ...observation, from: frame[0].t, to: frame.at(-1)!.t });
    }
    return out;
}

// Core Motion delivers the same five acceleration features, never a fake gyro.
export function fromMetrics(metrics: number[], gyro = NaN): Omit<Observation, "from" | "to"> | null {
    if (!Array.isArray(metrics) || metrics.length !== 5 || !metrics.every(Number.isFinite)) return null;
    const [mean, deviation, energy, jerk, periodicity] = metrics;
    if (mean < 5 || mean > 18 || deviation < 0 || energy < 0 || jerk < 0
        || periodicity < 0 || periodicity > 1 || gyro < 0) return null;
    const rms = Math.sqrt(energy);
    const bins = [
        logBin(rms, 0.04), logBin(deviation, 0.02), logBin(jerk, 0.5),
        Math.min(BINS - 1, Math.floor(periodicity * BINS)),
    ];
    if (Number.isFinite(gyro)) bins.push(logBin(gyro, 0.02));
    return {
        activity: rms < 0.22 && !(gyro > 0.12) ? "still" : "moving",
        bins, usable: rms < 8 && jerk < 160 && !(gyro > 10),
    };
}

function quantile(row: number[], q: number) {
    const rank = Math.ceil(total(row) * q);
    let seen = 0;
    return row.findIndex((count) => (seen += count) >= rank);
}

// An empirical distance, not a probability. Floors bound the effect of very
// little variation (e.g. a device lying flat). The gyro is optional.
function distance(rows: Distribution, observation: Pick<Observation, "bins">) {
    let squared = 0, used = 0;
    for (const [i, bin] of observation.bins.entries()) {
        const row = rows[i];
        if (total(row) < MIN_OBSERVATIONS) continue;
        const spread = Math.max(3, 2 * (quantile(row, 0.75) - quantile(row, 0.25)));
        squared += ((bin - quantile(row, 0.5)) / spread) ** 2;
        used++;
    }
    return used ? Math.sqrt(squared / used) : null;
}

export function compareToProfile(profile: MotionProfile, frames: Observation[]): PersonalResult {
    const activity = frames.at(-1)?.activity;
    const current = frames.filter((frame) => frame.activity === activity);
    const n_windows = current.length;
    if (!activity || n_windows < 2) return { status: "insufficient_signal", n_windows };
    const scores = current.map((f) => distance(profile[activity], f)).filter((s) => s !== null);
    if (scores.length < 2) return { status: "calibrating", activity, n_windows };
    const score = percentile(scores, 0.5)!;
    return { status: score > 1 ? "atypical" : "expected", score, activity, n_windows };
}

export function addObservation(profile: MotionProfile, frame: Omit<Observation, "from" | "to">) {
    const rows = profile[frame.activity];
    if (!frame.usable || (distance(rows, frame) ?? 0) > 1) return false;
    // Periodically halve counts without keeping a history. Round cumulative
    // totals so all mandatory metrics keep exactly the same denominator.
    if (total(rows[0]) >= MAX_OBSERVATIONS) {
        for (const row of rows) {
            let carry = 0;
            for (let i = 0; i < row.length; i++) {
                const n = row[i] + carry;
                row[i] = Math.floor(n / 2);
                carry = n % 2;
            }
        }
    }
    frame.bins.forEach((bin, i) => rows[i][bin]++);
    return true;
}

export const REFERENCE_SECONDS = MIN_OBSERVATIONS * WINDOW_MS / 1000;
