import AsyncStorage from "@react-native-async-storage/async-storage";

import { env, getSupabaseClient, withNetworkTimeout } from "./supabase";
import { logOperation } from "./telemetry";
import { storageKey } from "./development";
import { kdeCuts, type ZoneCuts } from "./zone";

export type HeatPoint = [lat: number, lng: number, weight: number];

type CrimeType = "all" | "furto" | "roubo" | "outros";
type DataSource = "supabase" | "static";
type HeatmapMeta = {
    crime_type?: string; period?: string; generator?: string;
    name?: string; weight?: string; municipality_ibge?: string | null;
};
type HotspotGrid = { points: HeatPoint[]; weight?: "relative_kde"; cuts?: ZoneCuts };
type CachedHeatmap = HotspotGrid & { origin: DataSource };

export type HeatmapPayload = {
    source: DataSource | "cache" | "unavailable";
    origin?: DataSource;
    crimeType: CrimeType;
    count: number;
    points: HeatPoint[];
};

const HOTSPOTS_KEY = storageKey("saifen.hotspots.v3");
const pending = new Map<CrimeType, Promise<HeatmapPayload>>();
let generalGrid: HotspotGrid | undefined;
let bundledGrid: HotspotGrid | undefined;

function relativeGrid(points: HeatPoint[]): HotspotGrid {
    return { points, weight: "relative_kde", cuts: kdeCuts(points) };
}

function staticGrid(points: HeatPoint[], meta: HeatmapMeta): HotspotGrid {
    const relative = meta.generator === "saifen_pipeline" && meta.name === "kde"
        && meta.weight === "relative_kde" && meta.municipality_ibge === "3550308"
        && meta.crime_type === "all" && meta.period === "all";
    return relative ? relativeGrid(points) : { points };
}

export function setBundledHeatmap(slice: {
    meta?: HeatmapMeta; count?: number; points?: unknown;
}) {
    bundledGrid = slice?.meta?.generator === "saifen_pipeline" && slice.meta.crime_type === "all"
        && (slice.meta.municipality_ibge == null || slice.meta.municipality_ibge === "3550308")
        && slice.meta.period === "all" && validPoints(slice.points) && slice.count === slice.points.length
        ? staticGrid(slice.points, slice.meta) : undefined;
}

function validPoints(points: unknown): points is HeatPoint[] {
    return Array.isArray(points) && points.length > 0 && points.every((point) =>
        Array.isArray(point) && point.length === 3 && point.every(Number.isFinite)
        && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180
        && point[2] >= 0 && point[2] <= 1
    );
}

async function tryFromSupabase(crimeType: CrimeType): Promise<HeatPoint[] | null> {
    try {
        const client = getSupabaseClient();
        if (!client) return null;
        const { data, error } = await withNetworkTimeout((signal) =>
            client.rpc("get_heatmap_grid", { p_crime_type: crimeType }).abortSignal(signal)
        );
        if (error || data?.type !== "FeatureCollection" || !Array.isArray(data.features)) return null;
        if (data.metadata?.crime_type !== crimeType || data.metadata.count !== data.features.length) return null;
        const points = data.features.map((feature: {
            geometry?: { type?: string; coordinates: number[][][] };
            properties?: { density?: number };
        }) => {
            if (feature.geometry?.type !== "Polygon") throw new Error("invalid_geometry");
            const ring = feature.geometry.coordinates[0] as number[][];
            if (ring.length < 4) throw new Error("invalid_ring");
            const last = ring[ring.length - 1];
            if (ring[0][0] !== last[0] || ring[0][1] !== last[1]) throw new Error("open_ring");
            const vertices = ring.slice(0, -1);
            if (!vertices.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
                throw new Error("invalid_coordinates");
            }
            const lng = vertices.reduce((sum, p) => sum + p[0], 0) / vertices.length;
            const lat = vertices.reduce((sum, p) => sum + p[1], 0) / vertices.length;
            return [lat, lng, feature.properties?.density];
        });
        return validPoints(points) ? points : null;
    } catch {
        return null;
    }
}

async function tryFromStatic(crimeType: CrimeType): Promise<HotspotGrid | null> {
    const base = env.SHARED_BASE?.replace(/\/$/, "");
    if (!base) return null;
    const suffix = crimeType === "all" ? "" : `__${crimeType}`;
    try {
        return await withNetworkTimeout(async (signal) => {
            const res = await fetch(`${base}/heatmaps/heatmap_points${suffix}.json`, { signal });
            if (!res.ok) return null;
            const { meta, points, count } = await res.json();
            return meta?.crime_type === crimeType && meta?.period === "all"
                && (meta.municipality_ibge == null || meta.municipality_ibge === "3550308")
                && validPoints(points) && points.length === count ? staticGrid(points, meta) : null;
        });
    } catch {
        return null;
    }
}

async function persistHotspots(crimeType: CrimeType, origin: DataSource, grid: HotspotGrid) {
    if (crimeType === "all") generalGrid = grid;
    try {
        // Rank truncation erased entire neighborhoods from offline alerts.
        await AsyncStorage.setItem(`${HOTSPOTS_KEY}.${crimeType}`, JSON.stringify({
            origin, points: grid.points, weight: grid.weight,
        }));
    } catch {
        logOperation("heatmap_cache", "error");
    }
}

async function loadCachedHeatmap(crimeType: CrimeType): Promise<CachedHeatmap | null> {
    try {
        const raw = await AsyncStorage.getItem(`${HOTSPOTS_KEY}.${crimeType}`);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if ((data?.origin === "supabase" || data?.origin === "static") && validPoints(data.points)) {
            // Never trust persisted thresholds. Old v3 entries have no declared weight.
            const relative = crimeType === "all" && data.origin === "static" && data.weight === "relative_kde";
            return { origin: data.origin, ...(relative ? relativeGrid(data.points) : { points: data.points }) };
        }
    } catch {
        logOperation("heatmap_cache", "error");
    }
    return null;
}

export async function loadZoneGrid(): Promise<HotspotGrid> {
    // Offline GPS and the WebView must use the same release even after an app update.
    if (bundledGrid?.weight === "relative_kde") return bundledGrid;
    if (generalGrid) return generalGrid;
    const cached = await loadCachedHeatmap("all");
    if (cached) generalGrid ??= cached;
    if (!generalGrid) await pending.get("all");
    return generalGrid ?? bundledGrid ?? { points: [] };
}

export async function loadCachedHotspots(): Promise<HeatPoint[]> {
    return (await loadZoneGrid()).points;
}

export function loadHeatmap(crimeType: CrimeType = "all"): Promise<HeatmapPayload> {
    const current = pending.get(crimeType);
    if (current) return current;
    const request = fetchHeatmap(crimeType).finally(() => pending.delete(crimeType));
    pending.set(crimeType, request);
    return request;
}

async function fetchHeatmap(crimeType: CrimeType): Promise<HeatmapPayload> {
    const started = Date.now();
    const remote = await tryFromSupabase(crimeType);
    const current = remote ? { points: remote } : await tryFromStatic(crimeType);
    if (current) {
        const source = remote ? "supabase" : "static";
        await persistHotspots(crimeType, source, current);
        logOperation("heatmap_load", "ok", { source, count: current.points.length, durationMs: Date.now() - started });
        return { source, crimeType, count: current.points.length, points: current.points };
    }

    const cached = crimeType === "all" && bundledGrid?.weight === "relative_kde"
        ? null : await loadCachedHeatmap(crimeType);
    if (crimeType === "all") generalGrid = cached ?? undefined;
    if (!cached && crimeType === "all" && bundledGrid) {
        logOperation("heatmap_load", "fallback", {
            source: "static", count: bundledGrid.points.length, durationMs: Date.now() - started,
        });
        return { source: "static", crimeType, count: bundledGrid.points.length, points: bundledGrid.points };
    }
    const points = cached?.points ?? [];
    logOperation("heatmap_load", cached ? "fallback" : "unavailable", {
        source: cached ? "cache" : "unknown", count: points.length, durationMs: Date.now() - started,
    });
    return {
        source: cached ? "cache" : "unavailable", origin: cached?.origin,
        crimeType, count: points.length, points,
    };
}
