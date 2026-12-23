import { TARGET_HZ, type CaptureQuality, type ImuSample } from "./types";
import { summarizeImuCapture } from "./imuQuality";
import type { MotionModel, MotionResult } from "./motion";

type Operation = "heatmap_load" | "heatmap_cache" | "zone_evaluate" | "panic_report" | "panic_flush";
type Outcome = "ok" | "fallback" | "error" | "queued" | "unavailable";
type Source = "supabase" | "static" | "cache" | "demo" | "unknown";

export function logOperation(
    event: Operation,
    outcome: Outcome,
    fields: { durationMs?: number; count?: number; source?: Source } = {}
): void {
    console.info(JSON.stringify({
        event, outcome, source: fields.source, count: fields.count,
        duration_ms: fields.durationMs,
    }));
}

export function logImuCapture(
    source: "device" | "synthetic", count: number, quality: CaptureQuality, outcome: "ok" | "error"
): void {
    console.info(JSON.stringify({ event: "imu_capture", schema_version: 2, outcome, source, count, quality }));
}

export function logMotionAnalysis(
    result: MotionResult, durationMs: number, simulated: boolean, model: MotionModel | null, samples: ImuSample[]
): void {
    const quality = summarizeImuCapture(samples, model?.sample_rate_hz ?? TARGET_HZ);
    let discard: string | undefined;
    if (result.status === "insufficient_signal") {
        if (!samples.length) discard = "empty";
        else if (quality.accel_magnitude_p50_m_s2 === 0) discard = "zero_signal";
        else if (quality.gap_count) discard = "gaps";
        else discard = "insufficient_coverage";
    }
    console.info(JSON.stringify({
        event: "imu_analysis", status: result.status, windows: result.n_windows,
        duration_ms: durationMs, source: simulated ? "synthetic" : "device",
        reference: model?.evaluation_mode, model_version: model?.version,
        score: "score" in result ? Number(result.score.toFixed(3)) : undefined,
        context: "context" in result ? result.context : undefined,
        count: samples.length, quality, discard,
    }));
}

export function logImuDiscard(reason: "cancelled" | "interrupted" | "unavailable" | "empty", count: number): void {
    console.info(JSON.stringify({ event: "imu_discard", reason, count }));
}
