import { windowSamples } from "./features";
import { percentile } from "./imuQuality";
import { MIN_WINDOW_COVERAGE, TARGET_HZ, type ImuSample } from "./types";

export const MOTION_CONTEXT_NAMES = {
    stationary: "Parado",
    walking: "Caminhada",
    stairs: "Escadas",
    running: "Corrida",
    vehicle: "Veículo",
    other: "Outro",
} as const;

type Context = keyof typeof MOTION_CONTEXT_NAMES;
const LEGACY_FEATURES = ["magnitude_mean", "magnitude_std", "magnitude_delta_rms"];
const FEATURES = [...LEGACY_FEATURES, "vector_energy", "vector_jerk_rms", "periodicity"];
type MotionReference = {
    center: number[];
    scale: number[];
    threshold: number;
    gyro_rms?: { center: number; scale: number };
};

export type MotionModel = {
    type: "motion_baseline";
    version: string;
    evaluation_mode: "synthetic_demo" | "normal_device_use";
    window_ms: number;
    overlap: number;
    sample_rate_hz: number;
    feature_names: string[];
    contexts: Partial<Record<Context, MotionReference>>;
};

export type MotionResult =
    | { status: "expected" | "atypical"; score: number; context: Context; n_windows: number }
    | { status: "insufficient_signal"; n_windows: number }
    | { status: "model_unavailable"; n_windows: 0 };

export function validateMotionModel(value: unknown): value is MotionModel {
    if (typeof value !== "object" || value === null) return false;
    const model = value as Partial<MotionModel>;
    const { sample_rate_hz: rate, window_ms: size, overlap, contexts, feature_names: names } = model;
    const expected = model.version === "1.0.0" ? LEGACY_FEATURES : FEATURES;
    if (model.type !== "motion_baseline" || !["1.0.0", "2.0.0"].includes(model.version ?? "")
        || (model.evaluation_mode !== "synthetic_demo" && model.evaluation_mode !== "normal_device_use")
        || typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0 || rate > 1000
        || typeof size !== "number" || !Number.isInteger(size) || size <= 0 || size > 60_000
        || size * rate < 2000 || typeof overlap !== "number" || !(overlap >= 0 && overlap < 1)
        || !Array.isArray(names) || names.length !== expected.length
        || !expected.every((name, index) => name === names[index])
        || !contexts || typeof contexts !== "object" || Array.isArray(contexts)) return false;
    const entries = Object.entries(contexts);
    return entries.length > 0 && entries.every(([name, ref]) =>
        Object.prototype.hasOwnProperty.call(MOTION_CONTEXT_NAMES, name) && ref
        && Array.isArray(ref.center) && ref.center.length === expected.length
        && ref.center.every(Number.isFinite) && Array.isArray(ref.scale)
        && ref.scale.length === expected.length
        && ref.scale.every((value) => Number.isFinite(value) && value > 0)
        && Number.isFinite(ref.threshold) && ref.threshold > 0
        && (ref.gyro_rms === undefined || (model.version === "2.0.0" && ref.gyro_rms !== null
            && Number.isFinite(ref.gyro_rms.center) && Number.isFinite(ref.gyro_rms.scale)
            && ref.gyro_rms.scale > 0))
    );
}

export function motionFeatures(frame: ImuSample[], hz = TARGET_HZ): number[] {
    const magnitude = frame.map((s) => Math.hypot(s.ax, s.ay, s.az));
    const mean = magnitude.reduce((sum, value) => sum + value, 0) / magnitude.length;
    const variance = magnitude.reduce((sum, value) => sum + (value - mean) ** 2, 0) / magnitude.length;
    let deltaSquared = 0;
    let gyroSquared = 0;
    let gyroCount = 0;
    for (let i = 0; i < frame.length; i++) {
        const sample = frame[i];
        if (i > 0) deltaSquared += (magnitude[i] - magnitude[i - 1]) ** 2;
        if (typeof sample.gyro_age_ms === "number") {
            gyroSquared += sample.gx ** 2 + sample.gy ** 2 + sample.gz ** 2;
            gyroCount++;
        }
    }
    let energy = 0;
    let jerkSquared = 0;
    const lags = new Float64Array(Math.min(Math.floor(hz), Math.floor(frame.length / 2)) + 1);
    const firstLag = Math.ceil(hz / 4);
    for (const axis of ["ax", "ay", "az"] as const) {
        const center = frame.reduce((sum, sample) => sum + sample[axis], 0) / frame.length;
        const dynamic = frame.map((sample) => sample[axis] - center);
        for (let i = 0; i < frame.length; i++) {
            energy += dynamic[i] ** 2;
            if (i > 0) jerkSquared += (dynamic[i] - dynamic[i - 1]) ** 2;
            for (let lag = firstLag; lag <= i && lag < lags.length; lag++) {
                lags[lag] += dynamic[i] * dynamic[i - lag];
            }
        }
    }
    const periodicity = Math.max(...lags) / (energy + frame.length * 0.05 ** 2);
    return [
        mean, Math.sqrt(variance), Math.sqrt(deltaSquared / (frame.length - 1)),
        energy / frame.length, Math.sqrt(jerkSquared / (frame.length - 1)) * hz, periodicity,
        gyroCount / frame.length >= MIN_WINDOW_COVERAGE ? Math.sqrt(gyroSquared / gyroCount) : NaN,
    ];
}

function referenceRatio(features: number[], reference: MotionReference): number {
    let count = reference.center.length;
    let squared = 0;
    for (let i = 0; i < count; i++) {
        squared += ((features[i] - reference.center[i]) / reference.scale[i]) ** 2;
    }
    const gyro = features[FEATURES.length];
    if (reference.gyro_rms && Number.isFinite(gyro)) {
        squared += ((gyro - reference.gyro_rms.center) / reference.gyro_rms.scale) ** 2;
        count++;
    }
    return Math.sqrt(squared / count) / reference.threshold;
}

export function analyzeMotion(samples: ImuSample[], model: MotionModel | null): MotionResult {
    if (!validateMotionModel(model)) return { status: "model_unavailable", n_windows: 0 };
    const windows = windowSamples(samples, model.window_ms, model.overlap, model.sample_rate_hz);
    const contexts = (Object.keys(model.contexts) as Context[]).sort();
    const counts = new Map<Context, number>();
    const scores = [];
    for (const window of windows) {
        const features = motionFeatures(window, model.sample_rate_hz);
        if (features[0] === 0) continue;
        let context = contexts[0];
        let score = Infinity;
        for (const candidate of contexts) {
            const ratio = referenceRatio(features, model.contexts[candidate]!);
            if (ratio < score) {
                context = candidate;
                score = ratio;
            }
        }
        if (!Number.isFinite(score)) continue;
        counts.set(context, (counts.get(context) ?? 0) + 1);
        scores.push(score);
    }
    const n_windows = scores.length;
    if (n_windows < 2) return { status: "insufficient_signal", n_windows };
    const score = percentile(scores, 0.5)!;
    const context = contexts.reduce((best, candidate) =>
        (counts.get(candidate) ?? 0) > (counts.get(best) ?? 0) ? candidate : best);
    return { status: score > 1 ? "atypical" : "expected", score, context, n_windows };
}
