import { Platform } from "react-native";
import { isRunningInExpoGo, requireOptionalNativeModule } from "expo";
import * as TaskManager from "expo-task-manager";
import { Pedometer } from "expo-sensors";
import { createMotionHistory, type Recorder } from "../services/motionHistory";
import { motionMonitor } from "../services/sensors";

const TASK = "SAIFEN_MOTION_HISTORY";
const recorder = Platform.OS === "ios" && !isRunningInExpoGo()
    ? requireOptionalNativeModule<Recorder>("SaifenMotion") : null;

// Keep Expo Go and builds without the optional iOS module on the live path.
// expo-background-task eagerly requires its own native binding when imported.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const background = recorder ? require("expo-background-task") as typeof import("expo-background-task") : null;

export const motionHistory = createMotionHistory(motionMonitor.calibration, recorder && background ? {
    recorder,
    async requestPermission() {
        // Expo's permission requester uses Core Motion's shared Motion & Fitness prompt.
        await Pedometer.requestPermissionsAsync();
    },
    async schedule(enabled) {
        const registered = await TaskManager.isTaskRegisteredAsync(TASK);
        if (enabled) {
            if (await background.getStatusAsync() !== background.BackgroundTaskStatus.Available) {
                throw Error("scheduler_unavailable");
            }
            if (!registered) await background.registerTaskAsync(TASK, { minimumInterval: 60 });
        } else if (registered) await background.unregisterTaskAsync(TASK);
    },
} : null);

if (background) {
    TaskManager.defineTask(TASK, async ({ error }) => {
        let expired = false;
        const subscription = background.addExpirationListener(() => { expired = true; });
        try {
            const ok = !error && await motionHistory.runWorker(() => !expired);
            return ok && !expired ? background.BackgroundTaskResult.Success : background.BackgroundTaskResult.Failed;
        } finally {
            subscription.remove();
        }
    });
}

export function setMotionForeground(active: boolean) {
    void motionHistory.setForeground(active);
    void motionMonitor.setForeground(active);
}
