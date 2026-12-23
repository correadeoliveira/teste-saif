import { Accelerometer, Gyroscope } from "expo-sensors";
import { Platform } from "react-native";

import { createImuCapture, sensorIntervalMs } from "./imuMerge";
import type { ImuSample } from "./types";

export type SensorUnsub = () => void;

export async function sensorsAvailable(useGyroscope = true): Promise<{ accel: boolean; gyro: boolean }> {
    const [accel, gyro] = await Promise.all([
        Accelerometer.isAvailableAsync().catch(() => false),
        useGyroscope ? Gyroscope.isAvailableAsync().catch(() => false) : false,
    ]);
    return { accel, gyro };
}

/**
 * Stream IMU a ~50 Hz. Emite no tick do acelerômetro, anexando o último gyro.
 */
export async function startSensorStream(
    onSample: (sample: ImuSample) => void,
    useGyroscope = true
): Promise<SensorUnsub> {
    const interval = sensorIntervalMs(Platform.OS);
    Accelerometer.setUpdateInterval(interval);
    const capture = createImuCapture();
    let subG: ReturnType<typeof Gyroscope.addListener> | undefined;
    if (useGyroscope) {
        try {
            Gyroscope.setUpdateInterval(interval);
            subG = Gyroscope.addListener(capture.gyroscope);
        } catch {
            // A gyroscope registration failure still allows accelerometer inference.
        }
    }
    try {
        const subA = Accelerometer.addListener((measurement) => {
            const sample = capture.accelerometer(measurement);
            if (sample) onSample(sample);
        });

        return () => {
            subA.remove();
            subG?.remove();
        };
    } catch (error) {
        subG?.remove();
        throw error;
    }
}

export function sensorPlatform(): string {
    return `${Platform.OS}@${Platform.Version}`;
}
