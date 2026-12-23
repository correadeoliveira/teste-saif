import type { CaptureQuality, ImuSample } from "./types";

export function maxSampleGapMs(targetHz: number): number {
    return Math.max(100, 5 * 1000 / targetHz);
}

export function percentile(values: number[], q: number): number | null {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const rank = (sorted.length - 1) * q;
    const lo = Math.floor(rank);
    return sorted[lo] + (sorted[Math.ceil(rank)] - sorted[lo]) * (rank - lo);
}

export function summarizeImuCapture(samples: ImuSample[], targetHz: number): CaptureQuality {
    const intervals: number[] = [];
    const deliveryJitter: number[] = [];
    const gyroAges: number[] = [];
    const times = new Set<number>();
    let sequenceGaps = 0;
    let duplicateTimes = 0;
    let outOfOrder = 0;
    let gapCount = 0;
    let maxGap = 0;
    let span = 0;
    let firstTime = Infinity;
    let lastTime = -Infinity;
    let sensorTimestamps = 0;
    let measuredTimestamps = 0;
    let gyroMeasurements = 0;
    let gyroMagnitudeSquared = 0;
    let prev: ImuSample | undefined;

    for (const sample of samples) {
        firstTime = Math.min(firstTime, sample.t);
        lastTime = Math.max(lastTime, sample.t);
        if (times.has(sample.t)) duplicateTimes++;
        times.add(sample.t);
        if (sample.clock === "sensor") sensorTimestamps++;
        if (sample.clock === "sensor" || sample.clock === "monotonic") measuredTimestamps++;
        if (sample.gyro_age_ms !== undefined) gyroMeasurements++;
        if (typeof sample.gyro_age_ms === "number") {
            gyroAges.push(sample.gyro_age_ms);
            gyroMagnitudeSquared += sample.gx ** 2 + sample.gy ** 2 + sample.gz ** 2;
        }
        if (sample.seq !== undefined) sequenceGaps += Math.max(0, sample.seq - (prev?.seq ?? -1) - 1);
        const delta = sample.t - (prev?.t ?? sample.t);
        if (prev && sample.clock === prev.clock && delta > 0) {
            intervals.push(delta);
            span += delta;
            maxGap = Math.max(maxGap, delta);
            if (delta > maxSampleGapMs(targetHz) + 1e-6) gapCount++;
            if (sample.clock === "sensor" && sample.delivery_ms !== undefined && prev.delivery_ms !== undefined) {
                deliveryJitter.push(Math.abs(sample.delivery_ms - prev.delivery_ms - delta));
            }
        }
        if (prev && sample.clock === prev.clock && delta < 0) outOfOrder++;
        prev = sample;
    }
    const intervalP50 = percentile(intervals, 0.5);
    const dynamicVariance = (['ax', 'ay', 'az'] as const).reduce((sum, axis) => {
        const mean = samples.reduce((total, sample) => total + sample[axis], 0) / samples.length;
        const variance = samples.reduce((total, sample) => total + (sample[axis] - mean) ** 2, 0);
        return sum + variance;
    }, 0);
    return {
        duration_ms: samples.length ? lastTime - firstTime : 0,
        observed_hz: span > 0 ? 1000 * intervals.length / span : 0,
        interval_p50_ms: intervalP50,
        jitter_p95_ms: intervalP50 === null ? null : percentile(intervals.map((dt) => Math.abs(dt - intervalP50)), 0.95),
        delivery_jitter_p95_ms: percentile(deliveryJitter, 0.95),
        max_gap_ms: maxGap,
        gap_count: gapCount,
        duplicate_timestamps: duplicateTimes,
        out_of_order_timestamps: outOfOrder,
        sequence_gaps: sequenceGaps,
        sensor_timestamp_fraction: measuredTimestamps ? sensorTimestamps / measuredTimestamps : null,
        gyro_coverage: gyroMeasurements ? gyroAges.length / gyroMeasurements : null,
        gyro_age_p95_ms: percentile(gyroAges, 0.95),
        accel_magnitude_p50_m_s2: percentile(samples.map((s) => Math.hypot(s.ax, s.ay, s.az)), 0.5),
        dynamic_accel_rms_m_s2: samples.length ? Math.sqrt(dynamicVariance / samples.length) : null,
        gyro_magnitude_rms_rad_s: gyroAges.length ? Math.sqrt(gyroMagnitudeSquared / gyroAges.length) : null,
    };
}

export function continuousImuSegments(samples: ImuSample[], targetHz: number, requireGyro: boolean): ImuSample[][] {
    const segments: ImuSample[][] = [];
    const maxGap = maxSampleGapMs(targetHz) + 1e-6;
    let segment: ImuSample[] = [];
    for (const sample of samples) {
        if (![sample.t, sample.ax, sample.ay, sample.az, sample.gx, sample.gy, sample.gz].every(Number.isFinite)
            || (requireGyro && sample.gyro_age_ms === null)) continue;
        const previous = segment[segment.length - 1];
        if (previous && (sample.clock !== previous.clock || sample.t < previous.t || sample.t - previous.t > maxGap)) {
            segments.push(segment);
            segment = [];
        }
        if (segment[segment.length - 1]?.t === sample.t) segment.pop();
        segment.push(sample);
    }
    if (segment.length) segments.push(segment);
    return segments;
}
