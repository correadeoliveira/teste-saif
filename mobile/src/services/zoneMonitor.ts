import { Platform } from "react-native";
import { isRunningInExpoGo } from "expo";
import * as Location from "expo-location";

import { getCurrent, requestBackgroundPermission, requestPermission, watch } from "./location";
import { configureNotifications, notificationsAllowed } from "./notifications";
import { LOCATION_TASK } from "../tasks/locationTask";
import { handleLocationSample } from "./zoneEngine";

export type MonitorMode = "background" | "foreground" | "off" | "sem permissão";

let mode: MonitorMode = "off";
let tracking: "background" | "foreground" | "off" = "off";
let stopForeground: (() => void) | null = null;
const modeListeners = new Set<(m: MonitorMode) => void>();

export function getMonitorMode(): MonitorMode {
    return mode;
}

export function subscribeMonitorMode(listener: (m: MonitorMode) => void): () => void {
    modeListeners.add(listener);
    listener(mode);
    return () => {
        modeListeners.delete(listener);
    };
}

function setMode(next: MonitorMode): void {
    mode = next;
    modeListeners.forEach((fn) => fn(next));
}

export async function refreshMonitorPermissions(): Promise<void> {
    await reconcileMonitor(false);
}

let starting: Promise<MonitorMode> | undefined;

export function startZoneMonitor(): Promise<MonitorMode> {
    return reconcileMonitor(true);
}

function reconcileMonitor(prompt: boolean): Promise<MonitorMode> {
    starting ??= startTracking(prompt).finally(() => { starting = undefined; });
    return starting;
}

async function startTracking(prompt: boolean): Promise<MonitorMode> {
    if (Platform.OS === "web") {
        setMode("off");
        return "off";
    }

    const alertsEnabled = await (prompt ? configureNotifications() : notificationsAllowed());
    const granted = prompt ? await requestPermission()
        : await Location.getForegroundPermissionsAsync().then((p) => p.granted, () => false);
    if (!granted) {
        await stopZoneMonitor();
        return "off";
    }

    // Settings and the OS can revoke "Always" or stop the native task while
    // the app is away. Reconcile both without asking for permission again.
    const bg = !isRunningInExpoGo() && (prompt ? await requestBackgroundPermission()
        : await Location.getBackgroundPermissionsAsync().then((p) => p.granted, () => false));
    if (bg) {
        try {
            const already = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
            if (!already) {
                await Location.startLocationUpdatesAsync(LOCATION_TASK, {
                    accuracy: Location.Accuracy.Balanced,
                    timeInterval: 20_000,
                    distanceInterval: 40,
                    deferredUpdatesInterval: 20_000,
                    showsBackgroundLocationIndicator: true,
                    foregroundService: {
                        notificationTitle: "SAIFEN",
                        notificationBody: "Monitorando zonas de risco",
                        notificationColor: "#00FF9F",
                    },
                });
            }
            stopForeground?.();
            stopForeground = null;
            tracking = "background";
            setMode(alertsEnabled ? tracking : "sem permissão");
            void evaluateCurrent();
            return mode;
        } catch {
            // Fall back to a foreground watch if the native task cannot run.
        }
    }

    if (tracking === "background") await stopZoneMonitor();
    if (tracking === "foreground") {
        setMode(alertsEnabled ? tracking : "sem permissão");
        void evaluateCurrent();
        return mode;
    }
    stopForeground?.();
    stopForeground = watch((coords) => {
        void handleLocationSample(coords).catch(() => {});
    }, {
        distanceInterval: 40,
        timeInterval: 15_000,
        onUnavailable: () => {
            tracking = "off";
            setMode("off");
        },
    });

    void evaluateCurrent();
    tracking = "foreground";
    setMode(alertsEnabled ? tracking : "sem permissão");
    return mode;
}

async function evaluateCurrent(): Promise<void> {
    try {
        const here = await getCurrent();
        if (here && mode !== "off") await handleLocationSample(here);
    } catch {
        // The location subscription can still deliver the next fix.
    }
}

export async function stopZoneMonitor(): Promise<void> {
    tracking = "off";
    stopForeground?.();
    stopForeground = null;
    try {
        const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
        if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    } catch {
        /* ignore */
    }
    setMode("off");
}
