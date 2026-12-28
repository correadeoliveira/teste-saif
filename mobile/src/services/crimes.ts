/** Relatos internos do SAIFEN. Cada evento é salvo antes da primeira tentativa. */
import AsyncStorage from "@react-native-async-storage/async-storage";

import { newUuid } from "./sessionStore";
import { storageKey } from "./development";
import { getSupabaseClient, isSupabaseConfigured, withNetworkTimeout } from "./supabase";
import { logOperation } from "./telemetry";

export type CrimeType = "furto" | "roubo" | "outros";

export type PanicOk = {
    ok: true;
    id: number | null;
    bo_number: string;
    crime_type: CrimeType;
    period: string | null;
    queued: boolean;
};

export type PanicErr = { ok: false; error: string; retry_after_sec?: number };
export type PanicResult = PanicOk | PanicErr;

type QueuedPanic = {
    event_id: string;
    lat: number;
    lng: number;
    crime_type: CrimeType;
    device_id: string;
    at: string;
    retry_at_ms?: number;
};

const QUEUE_KEY = storageKey("saifen.panic.queue");
const DEVICE_KEY = storageKey("saifen.panic.device");
const LEGACY_PROFILE_KEY = storageKey("saifen.profile");
const INITIAL_RETRY_MS = 5_000;
const MAX_RETRY_MS = 120_000;
const REPORT_INTERVAL_SECONDS = 120; // report_crime limit per device
let pending: Promise<unknown> = Promise.resolve();
let syncActive = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let backoff = INITIAL_RETRY_MS;

function serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(operation);
    pending = next.catch(() => undefined);
    return next;
}

async function deviceId(): Promise<string> {
    const saved = await AsyncStorage.getItem(DEVICE_KEY);
    if (saved) return saved;
    const legacy = await AsyncStorage.getItem(LEGACY_PROFILE_KEY);
    let previous: unknown;
    if (legacy) {
        try { previous = JSON.parse(legacy)?.device_id; } catch { /* Invalid legacy profile. */ }
    }
    const id = typeof previous === "string" && previous ? previous : newUuid();
    await AsyncStorage.setItem(DEVICE_KEY, id);
    if (legacy) await AsyncStorage.removeItem(LEGACY_PROFILE_KEY);
    return id;
}

async function writeQueue(items: QueuedPanic[]): Promise<void> {
    if (!items.length) await AsyncStorage.removeItem(QUEUE_KEY);
    else await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items));
}

async function readQueue(): Promise<QueuedPanic[]> {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const items = JSON.parse(raw) as QueuedPanic[];
    if (!Array.isArray(items)) throw new Error("invalid_queue");
    // Upgrade pending events from previous builds once, before any replay.
    if (items.some((item) => !item.event_id)) {
        for (const item of items) item.event_id ||= newUuid();
        await writeQueue(items);
    }
    return items;
}

async function postReport(item: QueuedPanic): Promise<PanicResult> {
    try {
        const client = getSupabaseClient();
        if (!client) return { ok: false, error: "not_configured" };
        const { data, error } = await withNetworkTimeout((signal) =>
            client.rpc("report_crime", {
                p_lat: item.lat,
                p_lng: item.lng,
                p_crime_type: item.crime_type,
                p_device_id: item.device_id,
                p_event_id: item.event_id,
                p_occurred_at: item.at,
            }).abortSignal(signal)
        );
        if (error || !data) return { ok: false, error: "network" };
        if (data.ok !== true) {
            return { ok: false, error: data.error ?? "network", retry_after_sec: data.retry_after_sec };
        }
        if (!Number.isInteger(data.id) || !data.bo_number) return { ok: false, error: "network" };
        return {
            ok: true, id: data.id, bo_number: data.bo_number,
            crime_type: item.crime_type, period: data.period ?? null, queued: false,
        };
    } catch {
        return { ok: false, error: "network" };
    }
}

async function sendWhenAllowed(item: QueuedPanic, queue: QueuedPanic[]): Promise<PanicResult> {
    // AppState transitions cancel timers. Keep the server deadline with the
    // pending report so a restart or another report cannot shorten it.
    const now = Date.now();
    const blocked = queue.find((event) =>
        event.device_id === item.device_id && (event.retry_at_ms ?? 0) > now
    );
    if (blocked?.retry_at_ms) {
        return { ok: false, error: "rate_limited", retry_after_sec: (blocked.retry_at_ms - now) / 1000 };
    }
    const result = await postReport(item);
    if (!result.ok && result.error === "rate_limited" && result.retry_after_sec && result.retry_after_sec > 0) {
        item.retry_at_ms = Date.now() + result.retry_after_sec * 1000;
        await writeQueue(queue);
    }
    return result;
}

function scheduleRetry(afterSeconds?: number): void {
    if (!syncActive || !isSupabaseConfigured()) return;
    clearTimeout(retryTimer);
    const delay = afterSeconds && afterSeconds > 0 ? Math.ceil(afterSeconds * 1000) : backoff;
    retryTimer = setTimeout(() => void flushPanicQueue(), delay);
    backoff = Math.min(backoff * 2, MAX_RETRY_MS);
}

function shouldRetry(result: PanicErr): boolean {
    return ["rate_limited", "network", "not_configured"].includes(result.error);
}

async function drainQueue(): Promise<void> {
    if (!isSupabaseConfigured()) return;
    let queue = await readQueue();
    let removed = 0;
    while (queue.length) {
        const result = await sendWhenAllowed(queue[0], queue);
        if (!result.ok && shouldRetry(result)) {
            scheduleRetry(result.retry_after_sec);
            break;
        }
        if (!result.ok) logOperation("panic_flush", "error");
        removed++;
        queue = queue.slice(1);
        await writeQueue(queue);
    }
    if (!queue.length) backoff = INITIAL_RETRY_MS;
    if (removed || queue.length) {
        logOperation("panic_flush", queue.length ? "queued" : "ok", { count: removed });
    }
}

export function flushPanicQueue(): Promise<void> {
    return serial(drainQueue).catch(() => {
        logOperation("panic_flush", "error");
        scheduleRetry();
    });
}

export function setPanicSyncActive(active: boolean): void {
    clearTimeout(retryTimer);
    syncActive = active;
    backoff = INITIAL_RETRY_MS;
    if (active) void flushPanicQueue();
}

export function reportPanic(input: {
    lat: number;
    lng: number;
    crimeType?: CrimeType;
}): Promise<PanicResult> {
    const started = Date.now();
    return serial(async (): Promise<PanicResult> => {
        if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng)
            || Math.abs(input.lat) > 90 || Math.abs(input.lng) > 180) {
            return { ok: false, error: "invalid_coords" };
        }

        const item: QueuedPanic = {
            event_id: newUuid(), device_id: await deviceId(),
            lat: input.lat, lng: input.lng, crime_type: input.crimeType ?? "outros",
            at: new Date(started).toISOString(),
        };
        const earlier = await readQueue();
        const queue = [...earlier, item];
        await writeQueue(queue);

        // The current report has priority. Replaying older items first would
        // consume the same device's rate limit before this request.
        const result = await sendWhenAllowed(item, queue);
        if (!result.ok && shouldRetry(result)) {
            scheduleRetry(result.retry_after_sec);
            const prefix = result.error === "not_configured" ? "LOCAL" : "QUEUED";
            return {
                ok: true, id: null, queued: true, crime_type: item.crime_type, period: null,
                bo_number: `${prefix}-${item.event_id}`,
            };
        }
        try {
            const waiting = earlier.find((event) => event.device_id === item.device_id);
            if (result.ok && waiting) waiting.retry_at_ms = Date.now() + REPORT_INTERVAL_SECONDS * 1000;
            await writeQueue(earlier);
            if (earlier.length) scheduleRetry(result.ok && waiting ? REPORT_INTERVAL_SECONDS : undefined);
        } catch {
            // A replay uses the same event ID if removing an acknowledged item failed.
            logOperation("panic_flush", "error");
            scheduleRetry();
        }
        return result;
    }).catch((): PanicErr => ({ ok: false, error: "storage" })).then((result) => {
        logOperation("panic_report", result.ok ? (result.queued ? "queued" : "ok") : "error", {
            durationMs: Date.now() - started,
        });
        return result;
    });
}
