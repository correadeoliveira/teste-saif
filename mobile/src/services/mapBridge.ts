import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { newUuid } from "./sessionStore";

export const MAP_ORIGIN = "https://saifen.invalid/";
export function localMapUrl(url: string): boolean {
    return url === MAP_ORIGIN || url === "about:blank";
}

const sources = new Set([
    "https://www.openstreetmap.org/copyright",
    "https://www.openstreetmap.org/fixthemap",
    "https://routing.openstreetmap.de/about.html",
    "https://creativecommons.org/licenses/by-sa/4.0/",
]);

type MapRequest = { type: "mapSource"; url: string } | { type: "locate" | "mapPosition" } | { type: "share"; json: string } | { type: "ready" };

export function mapRequest(raw: string): MapRequest | null {
    if (raw.length > 32_768) return null;
    try {
        const message = JSON.parse(raw);
        if (message?.type === "locate" || message?.type === "mapPosition" || message?.type === "ready") return { type: message.type };
        if (message?.type === "mapSource" && sources.has(message.url)) {
            return { type: "mapSource", url: message.url };
        }
        const result = message?.result;
        if (message?.type !== "share" || result?.version !== 1 || !Number.isFinite(Date.parse(result.completed_at))
            || !result.answers || typeof result.answers !== "object" || Array.isArray(result.answers)) return null;
        const values = Object.values(result.answers);
        if (!values.length || !values.every((v) => Array.isArray(v) && v.length && v.every((s) => typeof s === "string"))) return null;
        return { type: "share", json: JSON.stringify({
            version: 1, completed_at: result.completed_at, answers: result.answers,
        }) };
    } catch {
        return null;
    }
}

export async function shareAnswers(json: string) {
    if (!FileSystem.cacheDirectory || !(await Sharing.isAvailableAsync())) throw new Error("unavailable");
    const file = FileSystem.cacheDirectory + "saifen-respostas-" + newUuid() + ".json";
    try {
        await FileSystem.writeAsStringAsync(file, json);
        await Sharing.shareAsync(file, { mimeType: "application/json", UTI: "public.json" });
    } finally {
        await FileSystem.deleteAsync(file, { idempotent: true });
    }
}
