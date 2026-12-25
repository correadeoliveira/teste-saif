import { Platform } from "react-native";
import {
    AndroidImportance,
    getPermissionsAsync,
    requestPermissionsAsync,
    scheduleNotificationAsync,
    setNotificationChannelAsync,
    setNotificationHandler,
} from "expo-notifications";

const CHANNEL = "zone-critical";
let handlerReady = false;

function ensureHandler(): void {
    if (handlerReady || Platform.OS === "web") return;
    setNotificationHandler({
        handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: true,
            shouldSetBadge: false,
        }),
    });
    handlerReady = true;
}

export async function configureNotifications(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    try {
        ensureHandler();
        if (Platform.OS === "android") {
            await setNotificationChannelAsync(CHANNEL, {
                name: "Zonas críticas",
                importance: AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: "#FF5454",
            });
        }
        const { status } = await requestPermissionsAsync();
        return status === "granted";
    } catch {
        return false;
    }
}

export async function notificationsAllowed(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    try {
        return (await getPermissionsAsync()).status === "granted";
    } catch {
        return false;
    }
}

export async function notifyCriticalZone(body: string): Promise<boolean> {
    if (!(await notificationsAllowed())) return false;
    try {
        ensureHandler();
        await scheduleNotificationAsync({
            content: {
                title: "SAIFEN · ZONA CRÍTICA",
                body,
                sound: true,
            },
            trigger: Platform.OS === "android" ? { channelId: CHANNEL } : null,
        });
        return true;
    } catch {
        return false;
    }
}
