import { Accelerometer, Gyroscope } from "expo-sensors";
import { Platform } from "react-native";

import { createImuCapture, sensorIntervalMs } from "./imuMerge";
import { calibrationStorage } from "./calibrationStorage";
import { createMotionMonitor } from "./motionMonitor";
import type { ImuSample } from "./types";

export type SensorUnsub = () => void;

export async function sensorsAvailable(useGyroscope = true): Promise<{ accel: boolean; gyro: boolean }> {
    const [accel, gyro] = await Promise.all([
        Accelerometer.isAvailableAsync().catch(() => false),
        useGyroscope ? Gyroscope.isAvailableAsync().catch(() => false) : false,
    ]);
    return { accel, gyro };
}

// One native subscription per sensor. Each consumer has its own time origin,
// sequence numbers and gyro history, including an explicit mid-session capture.
type Reading = Parameters<ReturnType<typeof createImuCapture>["accelerometer"]>[0];
const accelerometers = new Set<(value: Reading) => void>();
const gyroscopes = new Set<(value: Reading) => void>();
let accelSub: SensorUnsub | undefined;
let gyroSub: SensorUnsub | undefined;

export function startSensorStream(
    onSample: (sample: ImuSample) => void,
    useGyroscope = true
): SensorUnsub {
    const interval = sensorIntervalMs(Platform.OS);
    const capture = createImuCapture();
    if (!accelSub) {
        Accelerometer.setUpdateInterval(interval);
        const sub = Accelerometer.addListener((reading) => accelerometers.forEach((fn) => fn(reading)));
        accelSub = () => sub.remove();
    }
    const receive = (reading: Reading) => {
        const sample = capture.accelerometer(reading);
        if (sample) onSample(sample);
    };
    accelerometers.add(receive);
    if (useGyroscope) {
        try {
            if (!gyroSub) {
                Gyroscope.setUpdateInterval(interval);
                const sub = Gyroscope.addListener((reading) => gyroscopes.forEach((fn) => fn(reading)));
                gyroSub = () => sub.remove();
            }
            gyroscopes.add(capture.gyroscope);
        } catch {
            // A gyroscope registration failure still allows accelerometer inference.
        }
    }
    return () => {
        if (!accelerometers.delete(receive)) return;
        gyroscopes.delete(capture.gyroscope);
        if (!accelerometers.size) {
            accelSub?.();
            accelSub = undefined;
        }
        if (!gyroscopes.size) {
            gyroSub?.();
            gyroSub = undefined;
        }
    };
}

export const motionMonitor = createMotionMonitor({ available: sensorsAvailable, start: startSensorStream, storage: calibrationStorage });

export function sensorPlatform(): string {
    return `${Platform.OS}@${Platform.Version}`;
}
