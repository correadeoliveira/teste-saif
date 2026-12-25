import type { ImuSample, Vec3T } from "./types";
import { MAX_GYRO_AGE_MS, STANDARD_GRAVITY, UPDATE_INTERVAL_MS } from "./types";

// On Android, expo-sensors forwards a sample only when elapsed > interval. Leave
// room for a 60 Hz sensor clock and resample to the model rate afterwards.
export function sensorIntervalMs(platform: string): number {
    return platform === "android" ? 15 : UPDATE_INTERVAL_MS;
}

type SensorMeasurement = Omit<Vec3T, "t"> & { timestamp?: number };
type GyroMeasurement = SensorMeasurement & { receivedMs: number };

export function createImuCapture(now: () => number = () => performance.now()) {
    let firstDelivery: number | undefined;
    let sensorOrigin: number | undefined;
    let seq = 0;
    const gyros: GyroMeasurement[] = [];

    return {
        gyroscope(measurement: SensorMeasurement): void {
            if (!finiteAxes(measurement)) return;
            gyros.push({ ...measurement, receivedMs: now() });
            if (gyros.length > 16) gyros.shift();
        },
        accelerometer(measurement: SensorMeasurement): ImuSample | null {
            const index = seq++;
            if (!finiteAxes(measurement)) return null;
            const receivedMs = now();
            firstDelivery ??= receivedMs;
            const deliveryMs = receivedMs - firstDelivery;
            const nativeMs = timestampMs(measurement.timestamp);
            if (nativeMs !== null) sensorOrigin ??= nativeMs - deliveryMs;

            let matched: GyroMeasurement | undefined;
            let age = Infinity;
            for (const gyro of gyros) {
                const gyroMs = timestampMs(gyro.timestamp);
                const delta = nativeMs !== null && gyroMs !== null
                    ? nativeMs - gyroMs
                    : receivedMs - gyro.receivedMs;
                if (delta >= -1e-6 && delta <= MAX_GYRO_AGE_MS + 1e-6 && delta < age) {
                    matched = gyro;
                    age = delta;
                }
            }
            return {
                seq: index,
                t: nativeMs !== null && sensorOrigin !== undefined
                    ? nativeMs - sensorOrigin
                    : deliveryMs,
                clock: nativeMs === null ? "monotonic" : "sensor",
                delivery_ms: deliveryMs,
                ax: measurement.x * STANDARD_GRAVITY,
                ay: measurement.y * STANDARD_GRAVITY,
                az: measurement.z * STANDARD_GRAVITY,
                gx: matched?.x ?? 0,
                gy: matched?.y ?? 0,
                gz: matched?.z ?? 0,
                gyro_age_ms: matched ? Math.min(MAX_GYRO_AGE_MS, Math.max(0, age)) : null,
            };
        },
    };
}

function finiteAxes({ x, y, z }: SensorMeasurement): boolean {
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
}

function timestampMs(value: number | undefined): number | null {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value * 1000 : null;
}

export function effectiveHz(nSamples: number, durationMs: number): number {
    if (durationMs <= 0) return 0;
    return (nSamples / durationMs) * 1000;
}
