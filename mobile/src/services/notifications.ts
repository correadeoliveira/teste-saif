import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

const CHANNEL = "zone-critical";
let handlerReady = false;

function ensureHandler(): void {
    if (handlerReady || Platform.OS === "web") return;
    Notifications.setNotificationHandler({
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
            await Notifications.setNotificationChannelAsync(CHANNEL, {
                name: "Zonas críticas",
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: "#FF5454",
            });
        }
        const { status } = await Notifications.requestPermissionsAsync();
        return status === "granted";
    } catch {
        return false;
    }
}

export async function notificationsAllowed(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    try {
        return (await Notifications.getPermissionsAsync()).status === "granted";
    } catch {
        return false;
    }
}

export async function notifyCriticalZone(body: string): Promise<boolean> {
    if (!(await notificationsAllowed())) return false;
    try {
        ensureHandler();
        await Notifications.scheduleNotificationAsync({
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
