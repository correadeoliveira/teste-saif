import React, { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import "./src/tasks/locationTask";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { refreshMonitorPermissions, startZoneMonitor } from "./src/services/zoneMonitor";
import { setPanicSyncActive } from "./src/services/crimes";
import { motionHistory, setMotionForeground } from "./src/tasks/motionTask";
import { loadHeatmap, setBundledHeatmap } from "./src/services/heatmap";

setBundledHeatmap(require("./.generated/map.json").general);

export default function App() {
    useEffect(() => {
        if (Platform.OS === "web") return;
        let timer: ReturnType<typeof setInterval> | undefined;
        const updateMotion = (active: boolean) => {
            clearInterval(timer);
            setMotionForeground(active);
            if (active && motionHistory.getSnapshot().status !== "unsupported") {
                timer = setInterval(() => void motionHistory.refresh(), 60_000);
            }
        };
        updateMotion(AppState.currentState === "active");
        void loadHeatmap("all");
        void startZoneMonitor();
        setPanicSyncActive(true);
        const subscription = AppState.addEventListener("change", (state) => {
            updateMotion(state === "active");
            setPanicSyncActive(state === "active");
            if (state === "active") void refreshMonitorPermissions();
        });
        return () => {
            subscription.remove();
            clearInterval(timer);
            setMotionForeground(false);
            setPanicSyncActive(false);
        };
    }, []);

    return (
        <SafeAreaProvider>
            <StatusBar style="light" />
            <RootNavigator />
        </SafeAreaProvider>
    );
}
