import React, { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import "./src/tasks/locationTask";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { refreshMonitorPermissions, startZoneMonitor } from "./src/services/zoneMonitor";
import { setPanicSyncActive } from "./src/services/crimes";

export default function App() {
    useEffect(() => {
        if (Platform.OS === "web") return;
        void startZoneMonitor();
        setPanicSyncActive(true);
        const subscription = AppState.addEventListener("change", (state) => {
            setPanicSyncActive(state === "active");
            if (state === "active") void refreshMonitorPermissions();
        });
        return () => {
            subscription.remove();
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
