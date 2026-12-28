import AsyncStorage from "@react-native-async-storage/async-storage";

import { loadZoneGrid } from "./heatmap";
import { usableFix, type Coords } from "./location";
import { notifyCriticalZone } from "./notifications";
import { getSupabaseClient, withNetworkTimeout } from "./supabase";
import { logOperation } from "./telemetry";
import { storageKey } from "./development";
import {
    classifyHotspotDensity,
    classifyZone,
    densityFromHotspots,
    shouldNotifyCritical,
    ZONE_RADIUS_M,
    type ZoneSnapshot,
} from "./zone";

const ZONE_MAX_AGE_MS = 60_000;
const ALERT_KEY = storageKey("saifen.zone.last-alert");
let snapshot: ZoneSnapshot | null = null;
let lastAlert: ZoneSnapshot | null | undefined;
let latestFix = 0;
let publishing = Promise.resolve();
const listeners = new Set<() => void>();

export function getZoneSnapshot(): ZoneSnapshot | null {
    if (!snapshot) return null;
    const age = Date.now() - Date.parse(snapshot.at);
    return age >= 0 && age < ZONE_MAX_AGE_MS ? snapshot : null;
}

// Expire the HUD even if the OS stops delivering fixes without revoking permission.
export function subscribeZone(listener: (s: ZoneSnapshot | null) => void): () => void {
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
        clearTimeout(expiry);
        const current = getZoneSnapshot();
        listener(current);
        if (current) {
            const remaining = Date.parse(current.at) + ZONE_MAX_AGE_MS - Date.now();
            expiry = setTimeout(refresh, Math.max(0, remaining));
        }
    };
    listeners.add(refresh);
    refresh();
    return () => {
        clearTimeout(expiry);
        listeners.delete(refresh);
    };
}

async function loadLastAlert(): Promise<ZoneSnapshot | null> {
    try {
        // Old snapshots described the latest GPS reading, not a delivered alert.
        await AsyncStorage.removeItem(storageKey("saifen.zone.snapshot"));
        const raw = await AsyncStorage.getItem(ALERT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as ZoneSnapshot;
        if (parsed?.level === "critical" && Number.isFinite(parsed.lat)
            && Number.isFinite(parsed.lng) && Number.isFinite(Date.parse(parsed.at))) {
            return parsed;
        }
    } catch {
        logOperation("zone_evaluate", "error");
    }
    return null;
}

export async function evaluateCoords(lat: number, lng: number, timestamp = Date.now()): Promise<ZoneSnapshot> {
    const at = new Date(timestamp).toISOString();
    try {
        const client = getSupabaseClient();
        if (client) {
            const { data, error } = await withNetworkTimeout((signal) => client.rpc("zone_risk", {
                p_lat: lat, p_lng: lng, p_radius_meters: ZONE_RADIUS_M,
            }).abortSignal(signal));
            if (!error && data && typeof data === "object") {
                const { nearby_count: nearbyCount, max_density: maxDensity, level } = data;
                if (level === "unknown") {
                    return { level, source: "unknown", nearbyCount: 0, maxDensity: 0, lat, lng, at };
                }
                if (!Number.isInteger(nearbyCount) || nearbyCount < 0 || !Number.isFinite(maxDensity)
                    || maxDensity < 0 || maxDensity > 1 || level !== classifyZone(nearbyCount, maxDensity)) {
                    throw new Error("invalid_zone");
                }
                return { level, source: "supabase", nearbyCount, maxDensity, lat, lng, at };
            }
        }
    } catch {
        /* The verified cache can still provide a density estimate. */
    }

    const { points, cuts } = await loadZoneGrid();
    const maxDensity = densityFromHotspots(lat, lng, points);
    return {
        level: classifyHotspotDensity(maxDensity, cuts),
        source: maxDensity === null ? "unknown" : "hotspots",
        nearbyCount: 0,
        maxDensity: maxDensity ?? 0,
        lat, lng, at,
    };
}

async function publish(next: ZoneSnapshot, started: number): Promise<void> {
    if (lastAlert === undefined) lastAlert = await loadLastAlert();
    if (Date.parse(next.at) < Math.trunc(latestFix)) return;
    if (snapshot?.source !== next.source || snapshot?.level !== next.level) {
        const source = next.source === "hotspots" ? "cache" : next.source;
        logOperation("zone_evaluate", source === "unknown" ? "unavailable" : "ok", {
            source, durationMs: Date.now() - started,
        });
    }
    snapshot = next;
    listeners.forEach((fn) => fn());
    if (shouldNotifyCritical(lastAlert, next)) {
        const body = next.source === "hotspots"
            ? "Densidade crítica estimada pelo mapa local."
            : `Risco crítico nesta área. ${next.nearbyCount} ocorrência(s) em ${ZONE_RADIUS_M} m.`;
        if (await notifyCriticalZone(body)) {
            lastAlert = { ...next, at: new Date().toISOString() };
            await AsyncStorage.setItem(ALERT_KEY, JSON.stringify(lastAlert));
        }
    } else if (lastAlert && next.level !== "critical" && next.level !== "unknown") {
        lastAlert = null;
        await AsyncStorage.removeItem(ALERT_KEY);
    }
}

export async function handleLocationSample(coords: Coords): Promise<void> {
    // Parallel RPCs may complete out of order. Only publish the newest fix,
    // and serialize alert decisions so they share the last successful delivery.
    if (!usableFix(coords, ZONE_MAX_AGE_MS) || coords.timestamp <= latestFix) return;
    latestFix = coords.timestamp;
    const started = Date.now();
    const next = await evaluateCoords(coords.lat, coords.lng, coords.timestamp);
    if (coords.timestamp < latestFix || !usableFix(coords, ZONE_MAX_AGE_MS)) return;
    publishing = publishing.then(() => publish(next, started)).catch(() => logOperation("zone_evaluate", "error"));
    await publishing;
}
