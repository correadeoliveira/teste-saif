import type { HeatPoint } from "./heatmap";

export type ZoneLevel = "low" | "medium" | "high" | "critical";

export type ZoneSnapshot = {
    level: ZoneLevel | "unknown";
    source: "supabase" | "hotspots" | "unknown";
    nearbyCount: number;
    maxDensity: number;
    lat: number;
    lng: number;
    at: string;
};

export const ZONE_RADIUS_M = 250;
export const CRITICAL_COOLDOWN_MS = 15 * 60 * 1000;

export function haversineMeters(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number
): number {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const r = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function classifyZone(nearbyCount: number, maxDensity: number): ZoneLevel {
    if (maxDensity >= 0.75 || nearbyCount >= 20) return "critical";
    if (maxDensity >= 0.4 || nearbyCount >= 8) return "high";
    if (maxDensity >= 0.2 || nearbyCount >= 3) return "medium";
    return "low";
}

export type ZoneCuts = { p70: number; p90: number; p97: number };

// Same interpolation as shared/web/risk.js. Compute once per validated general slice,
// never on the points near a GPS fix. The SQL RPC keeps its own absolute thresholds.
export function kdeCuts(points: HeatPoint[]): ZoneCuts | undefined {
    const sorted = points.map((point) => point[2]).sort((a, b) => a - b);
    const quantile = (fraction: number) => {
        const pos = (sorted.length - 1) * fraction;
        const lo = Math.floor(pos);
        return sorted[lo] + (sorted[Math.ceil(pos)] - sorted[lo]) * (pos - lo);
    };
    const [p70, p90, p97] = [0.70, 0.90, 0.97].map(quantile);
    // A flat distribution must not turn every point into a critical notification.
    return p70 > 0 && p70 < p90 && p90 < p97 ? { p70, p90, p97 } : undefined;
}

export function classifyHotspotDensity(density: number | null, cuts?: ZoneCuts): ZoneSnapshot["level"] {
    if (density === null) return "unknown";
    if (!cuts) return classifyZone(0, density);
    if (density >= cuts.p97) return "critical";
    if (density >= cuts.p90) return "high";
    if (density >= cuts.p70) return "medium";
    return "low";
}

/** Hotspots KDE: densidade máxima num raio (fallback offline). */
export function densityFromHotspots(
    lat: number,
    lng: number,
    points: HeatPoint[],
    radiusM = ZONE_RADIUS_M
): number | null {
    let max: number | null = null;
    for (const [plat, plng, weight] of points) {
        if (Math.abs(plat - lat) > radiusM / 110_000) continue;
        if (haversineMeters(lat, lng, plat, plng) <= radiusM) {
            max = Math.max(max ?? 0, weight);
        }
    }
    return max;
}

export function classifyFromHotspots(
    lat: number,
    lng: number,
    points: HeatPoint[],
    cuts?: ZoneCuts
): ZoneSnapshot["level"] {
    return classifyHotspotDensity(densityFromHotspots(lat, lng, points), cuts);
}

export function shouldNotifyCritical(
    previous: ZoneSnapshot | null,
    next: ZoneSnapshot,
    now = Date.now()
): boolean {
    if (next.level !== "critical") return false;
    if (!previous || previous.level !== "critical") return true;
    const elapsed = now - Date.parse(previous.at);
    if (Number.isNaN(elapsed)) return true;
    const moved = haversineMeters(previous.lat, previous.lng, next.lat, next.lng) > 400;
    return elapsed >= CRITICAL_COOLDOWN_MS && moved;
}

export const ZONE_LABEL: Record<ZoneSnapshot["level"], string> = {
    unknown: "indisponível",
    low: "BAIXO",
    medium: "MÉDIO",
    high: "ALTO",
    critical: "CRÍTICO",
};
