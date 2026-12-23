import type { ImuSample } from "./types";
import { continuousImuSegments } from "./imuQuality";
import { MIN_WINDOW_COVERAGE, TARGET_HZ, WINDOW_MS, WINDOW_OVERLAP } from "./types";

export const AXES = ["ax", "ay", "az", "gx", "gy", "gz", "mag_a"] as const;
export const STATS = ["mean", "std", "min", "max", "rms", "energy"] as const;

export const FEATURE_NAMES: string[] = [
    ...AXES.flatMap((axis) => STATS.map((stat) => `${axis}_${stat}`)),
    "sma_accel",
];

type AxisKey = "ax" | "ay" | "az" | "gx" | "gy" | "gz";

function statsOf(xs: number[]): number[] {
    if (!xs.length) return [0, 0, 0, 0, 0, 0];
    let sum = 0;
    let energy = 0;
    let min = xs[0];
    let max = xs[0];
    for (const x of xs) {
        sum += x;
        energy += x * x;
        min = Math.min(min, x);
        max = Math.max(max, x);
    }
    const mean = sum / xs.length;
    let variance = 0;
    for (const x of xs) variance += (x - mean) * (x - mean);
    return [mean, Math.sqrt(variance / xs.length), min, max, Math.sqrt(energy / xs.length), energy];
}

export function extractWindowFeatures(samples: ImuSample[], names: string[] = FEATURE_NAMES): number[] {
    const byName: Record<string, number> = {};
    const wanted = new Set(names);
    for (const axis of AXES) {
        if (!STATS.some((stat) => wanted.has(`${axis}_${stat}`))) continue;
        const series = axis === "mag_a"
            ? samples.map(({ ax, ay, az }) => Math.sqrt(ax * ax + ay * ay + az * az))
            : samples.map((sample) => sample[axis]);
        const stats = statsOf(series);
        STATS.forEach((stat, index) => { byName[`${axis}_${stat}`] = stats[index]; });
    }
    if (wanted.has("sma_accel") && samples.length) {
        const sum = samples.reduce((s, p) => s + Math.abs(p.ax) + Math.abs(p.ay) + Math.abs(p.az), 0);
        byName.sma_accel = sum / samples.length;
    }
    return names.map((name) => byName[name] ?? 0);
}

function uniqueSorted(samples: ImuSample[]): ImuSample[] {
    const byT = new Map<number, ImuSample>();
    for (const s of samples) byT.set(s.t, s);
    return [...byT.values()].sort((a, b) => a.t - b.t);
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

export function resampleSamples(samples: ImuSample[], targetHz: number = TARGET_HZ): ImuSample[] {
    const src = uniqueSorted(samples);
    if (src.length === 0) return [];
    if (src.length === 1) return [{ ...src[0] }];
    const t0 = src[0].t;
    const t1 = src[src.length - 1].t;
    if (t1 <= t0) return [{ ...src[0] }];
    const dt = 1000 / targetHz;
    const out: ImuSample[] = [];
    const keys: AxisKey[] = ["ax", "ay", "az", "gx", "gy", "gz"];
    let lo = 0;
    const steps = Math.floor((t1 - t0) / dt + 1e-9);
    for (let i = 0; i <= steps; i++) {
        const t = t0 + i * dt;
        const last = src.length - 1;
        if (t <= src[0].t) {
            out.push({ ...src[0], t });
            continue;
        }
        if (t >= src[last].t) {
            out.push({ ...src[last], t });
            continue;
        }
        while (lo < last - 1 && src[lo + 1].t <= t) lo += 1;
        const a = src[lo];
        const b = src[lo + 1];
        const u = (t - a.t) / (b.t - a.t || 1);
        const row: ImuSample = { t, ax: 0, ay: 0, az: 0, gx: 0, gy: 0, gz: 0 };
        for (const k of keys) row[k] = lerp(a[k], b[k], u);
        if (a.gyro_age_ms !== undefined || b.gyro_age_ms !== undefined) {
            row.gyro_age_ms = t === a.t ? a.gyro_age_ms :
                typeof a.gyro_age_ms === "number" && typeof b.gyro_age_ms === "number"
                    ? lerp(a.gyro_age_ms, b.gyro_age_ms, u) : null;
        }
        out.push(row);
    }
    return out;
}

export function windowSamples(
    samples: ImuSample[],
    windowMs: number = WINDOW_MS,
    overlap: number = WINDOW_OVERLAP,
    targetHz: number = TARGET_HZ,
    requireGyro = false
): ImuSample[][] {
    const winN = Math.max(1, Math.round((windowMs / 1000) * targetHz));
    const hopN = Math.max(1, Math.round(winN * (1 - overlap)));
    const minSamples = Math.ceil(winN * MIN_WINDOW_COVERAGE);
    const windows: ImuSample[][] = [];
    for (const segment of continuousImuSegments(samples, targetHz, requireGyro)) {
        const rs = resampleSamples(segment, targetHz);
        let first = 0;
        let end = 0;
        for (let i = 0; i + winN <= rs.length; i += hopN) {
            const from = rs[i].t - 1e-6;
            const to = rs[i + winN - 1].t + 1e-6;
            while (first < segment.length && segment[first].t < from) first++;
            while (end < segment.length && segment[end].t <= to) end++;
            if (end - first >= minSamples) windows.push(rs.slice(i, i + winN));
        }
    }
    return windows;
}
