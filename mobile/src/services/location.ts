import * as Location from "expo-location";

export type Coords = { lat: number; lng: number; accuracy: number | null; timestamp: number };
const FIX_MAX_AGE_MS = 15_000;
const MAX_ACCURACY_M = 250;

export function usableFix(coords: Coords, maxAgeMs = FIX_MAX_AGE_MS): boolean {
    const age = Date.now() - coords.timestamp;
    return age >= 0 && age <= maxAgeMs
        && Number.isFinite(coords.lat) && Math.abs(coords.lat) <= 90
        && Number.isFinite(coords.lng) && Math.abs(coords.lng) <= 180
        && coords.accuracy !== null && coords.accuracy >= 0 && coords.accuracy <= MAX_ACCURACY_M;
}

let permissionRequest: Promise<boolean> | null = null;

export function requestPermission(): Promise<boolean> {
    permissionRequest ??= Promise.resolve()
        .then(() => Location.requestForegroundPermissionsAsync())
        .then(({ status }) => status === "granted", () => false)
        .finally(() => { permissionRequest = null; });
    return permissionRequest;
}

export async function requestBackgroundPermission(): Promise<boolean> {
    try {
        if (!(await Location.isBackgroundLocationAvailableAsync())) return false;
        const { status } = await Location.requestBackgroundPermissionsAsync();
        return status === "granted";
    } catch {
        return false;
    }
}

export function toCoords({ coords, timestamp }: Location.LocationObject): Coords {
    return { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, timestamp };
}

export async function getCurrent(): Promise<Coords | null> {
    if (!(await requestPermission())) return null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        const last = await Location.getLastKnownPositionAsync({
            maxAge: FIX_MAX_AGE_MS,
            requiredAccuracy: MAX_ACCURACY_M,
        }).catch(() => null);
        if (last && usableFix(toCoords(last))) return toCoords(last);

        const pos = await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            new Promise<null>((resolve) => { timeout = setTimeout(() => resolve(null), 8_000); }),
        ]);
        return pos && usableFix(toCoords(pos)) ? toCoords(pos) : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

export function watch(
    onUpdate: (c: Coords) => void,
    opts: { distanceInterval?: number; timeInterval?: number; onUnavailable?: () => void } = {}
): () => void {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    const unavailable = () => { if (!cancelled) opts.onUnavailable?.(); };

    void (async () => {
        const granted = await requestPermission();
        if (cancelled) return;
        if (!granted) {
            unavailable();
            return;
        }
        const next = await Location.watchPositionAsync(
            {
                accuracy: Location.Accuracy.Balanced,
                distanceInterval: opts.distanceInterval ?? 25,
                timeInterval: opts.timeInterval ?? 10_000,
            },
            (pos) => { if (!cancelled) onUpdate(toCoords(pos)); },
            unavailable
        );
        if (cancelled) next.remove();
        else sub = next;
    })().catch(unavailable);

    return () => {
        cancelled = true;
        sub?.remove();
    };
}
