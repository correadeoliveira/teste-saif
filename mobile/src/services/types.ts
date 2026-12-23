export type ImuSample = {
    t: number;
    ax: number;
    ay: number;
    az: number;
    gx: number;
    gy: number;
    gz: number;
    seq?: number;
    clock?: "sensor" | "monotonic" | "synthetic";
    delivery_ms?: number;
    gyro_age_ms?: number | null;
};

export type Vec3T = {
    t: number;
    x: number;
    y: number;
    z: number;
};

export type SessionLabel = "genuine" | "impostor" | "unlabeled";
export type MotionLabel = "normal_presumed" | "normal_reviewed" | "atypical";

export type CaptureQuality = {
    duration_ms: number;
    observed_hz: number;
    interval_p50_ms: number | null;
    jitter_p95_ms: number | null;
    delivery_jitter_p95_ms: number | null;
    max_gap_ms: number;
    gap_count: number;
    duplicate_timestamps: number;
    out_of_order_timestamps: number;
    sequence_gaps: number;
    sensor_timestamp_fraction: number | null;
    gyro_coverage: number | null;
    gyro_age_p95_ms: number | null;
    accel_magnitude_p50_m_s2: number | null;
    dynamic_accel_rms_m_s2: number | null;
    gyro_magnitude_rms_rad_s: number | null;
};

export type SessionMeta = {
    session_id: string;
    subject_id: string;
    activity: string;
    label: SessionLabel;
    label_source?: "app_flow" | "unlabeled";
    motion_label?: MotionLabel;
    started_at: string;
    ended_at: string;
    expires_at?: string;
    n_samples: number;
    sample_rate_target_hz: number;
    sample_rate_effective_hz: number;
    platform: string;
    duration_ms: number;
    schema_version?: 2;
    capture?: {
        source: "device" | "synthetic";
        timestamp_unit: "ms";
        acceleration_unit: "m/s2";
        angular_velocity_unit: "rad/s";
        quality: CaptureQuality;
    };
    path_jsonl?: string;
    path_meta?: string;
};

export type BehaviorModel = {
    version: string;
    type: "logistic_regression";
    feature_names: string[];
    scaler: { mean: number[]; scale: number[] };
    coef: number[];
    intercept: number;
    threshold: number;
    window_ms: number;
    overlap: number;
    sample_rate_hz: number;
    label_positive: "genuine";
};

export const TARGET_HZ = 50;
export const UPDATE_INTERVAL_MS = 1000 / TARGET_HZ;
export const DEFAULT_CAPTURE_MS = 10_000;
export const WINDOW_MS = 2_000;
export const WINDOW_OVERLAP = 0.5;
export const STANDARD_GRAVITY = 9.80665;
export const MAX_GYRO_AGE_MS = 60;
export const MIN_WINDOW_COVERAGE = 0.7;
