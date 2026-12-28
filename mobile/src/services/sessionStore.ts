import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { ImuSample, MotionLabel, SessionLabel, SessionMeta } from "./types";
import { TARGET_HZ } from "./types";
import { summarizeImuCapture } from "./imuQuality";
import { logImuCapture, logImuDiscard } from "./telemetry";
import { localDevelopment, storageKey } from "./development";

const SUBJECT_KEY = storageKey("saifen.subject_id");
export const CAPTURE_RETENTION_DAYS = 30;
const CAPTURE_RETENTION_MS = CAPTURE_RETENTION_DAYS * 86_400_000;
const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
let subjectRequest: Promise<string> | null = null;

function rootDir(): string {
    const base = FileSystem.documentDirectory;
    if (!base) throw new Error("FileSystem.documentDirectory indisponível");
    return `${base}${localDevelopment ? "behavior-dev" : "behavior"}/`;
}

export function getSubjectId(): Promise<string> {
    subjectRequest ??= AsyncStorage.getItem(SUBJECT_KEY).then(async (existing) => {
        if (existing) return existing;
        const pseudonym = newUuid();
        await AsyncStorage.setItem(SUBJECT_KEY, pseudonym);
        return pseudonym;
    }).finally(() => { subjectRequest = null; });
    return subjectRequest;
}

export async function setSubjectId(id: string): Promise<void> {
    await AsyncStorage.setItem(SUBJECT_KEY, id);
}

export function newSessionId(): string {
    return newUuid();
}

/** Local identifier for recordings and queued events. */
export function newUuid(): string {
    const g = globalThis as { crypto?: { randomUUID?: () => string } };
    if (g.crypto?.randomUUID) return g.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

async function ensureDir(path: string): Promise<void> {
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) {
        await FileSystem.makeDirectoryAsync(path, { intermediates: true });
    }
}

export function sessionPaths(subjectId: string, sessionId: string): {
    dir: string;
    jsonl: string;
    meta: string;
} {
    if (!SAFE_ID.test(subjectId) || !SAFE_ID.test(sessionId)) throw new Error("ID de coleta inválido.");
    const dir = `${rootDir()}${subjectId}/`;
    return {
        dir,
        jsonl: `${dir}${sessionId}.jsonl`,
        meta: `${dir}${sessionId}.meta.json`,
    };
}

export async function persistSession(opts: {
    samples: ImuSample[];
    startedAt: Date;
    endedAt: Date;
    activity: string;
    label: SessionLabel;
    motionLabel?: MotionLabel;
    subjectId?: string;
    sessionId?: string;
    targetHz?: number;
}): Promise<SessionMeta> {
    if (!opts.samples.length) {
        logImuDiscard("empty", 0);
        throw new Error("Nenhuma amostra recebida do sensor.");
    }
    const subjectId = opts.subjectId ?? (await getSubjectId());
    const sessionId = opts.sessionId ?? newSessionId();
    const { dir, jsonl, meta } = sessionPaths(subjectId, sessionId);
    const targetHz = opts.targetHz ?? TARGET_HZ;
    const source = opts.activity.endsWith("_sim") ? "synthetic" : "device";
    const quality = summarizeImuCapture(opts.samples, targetHz);
    const payload = opts.samples.map((s) => JSON.stringify(s)).join("\n") + "\n";

    const record: SessionMeta = {
        schema_version: 2,
        session_id: sessionId,
        subject_id: subjectId,
        activity: opts.activity,
        label: opts.label,
        label_source: opts.label === "unlabeled" ? "unlabeled" : "app_flow",
        motion_label: opts.motionLabel,
        started_at: opts.startedAt.toISOString(),
        ended_at: opts.endedAt.toISOString(),
        expires_at: new Date(opts.endedAt.getTime() + CAPTURE_RETENTION_MS).toISOString(),
        n_samples: opts.samples.length,
        sample_rate_target_hz: targetHz,
        sample_rate_effective_hz: quality.observed_hz,
        platform: `${Platform.OS}@${String(Platform.Version)}`,
        duration_ms: quality.duration_ms,
        capture: {
            source,
            timestamp_unit: "ms",
            acceleration_unit: "m/s2",
            angular_velocity_unit: "rad/s",
            quality,
        },
    };
    const stagedMeta = `${meta}.tmp`;
    let created = false;
    try {
        await ensureDir(dir);
        if ((await FileSystem.getInfoAsync(jsonl)).exists) throw new Error("Coleta já gravada.");
        created = true;
        await FileSystem.writeAsStringAsync(jsonl, payload, { encoding: FileSystem.EncodingType.UTF8 });
        await FileSystem.writeAsStringAsync(stagedMeta, JSON.stringify(record, null, 2), {
            encoding: FileSystem.EncodingType.UTF8,
        });
        await FileSystem.moveAsync({ from: stagedMeta, to: meta });
    } catch (error) {
        if (created) await Promise.allSettled([
            FileSystem.deleteAsync(stagedMeta, { idempotent: true }),
            FileSystem.deleteAsync(jsonl, { idempotent: true }),
        ]);
        logImuCapture(source, opts.samples.length, quality, "error");
        throw error;
    }
    logImuCapture(source, opts.samples.length, quality, "ok");
    return { ...record, path_jsonl: jsonl, path_meta: meta };
}

export async function deleteSession(session: SessionMeta): Promise<void> {
    const { jsonl, meta } = sessionPaths(session.subject_id, session.session_id);
    await FileSystem.deleteAsync(jsonl, { idempotent: true });
    await FileSystem.deleteAsync(meta, { idempotent: true });
}

async function cleanInterruptedCaptures(dir: string, names: Set<string>, now: number): Promise<void> {
    for (const name of names) {
        const match = /^(.+)\.(jsonl|meta\.json\.tmp|meta\.json)$/.exec(name);
        if (!match || !SAFE_ID.test(match[1])) continue;
        const [, id, extension] = match;
        const sibling = extension === "jsonl" ? `${id}.meta.json` : `${id}.jsonl`;
        const temporary = extension === "meta.json.tmp";
        if (!temporary && names.has(sibling)) continue;
        const path = dir + name;
        const info = await FileSystem.getInfoAsync(path);
        // Expo reports seconds, while expiry and Date.now() use milliseconds.
        if (!info.exists || info.isDirectory || !Number.isFinite(info.modificationTime)
            || info.modificationTime <= 0 || info.modificationTime * 1000 > now - CAPTURE_RETENTION_MS) continue;
        if (!temporary && (await FileSystem.getInfoAsync(dir + sibling)).exists) continue;
        await FileSystem.deleteAsync(path, { idempotent: true });
        names.delete(name);
    }
}

export async function listSessions(subjectId?: string, now = Date.now()): Promise<SessionMeta[]> {
    const sid = subjectId ?? (await getSubjectId());
    if (!SAFE_ID.test(sid)) throw new Error("ID de participante inválido.");
    const dir = `${rootDir()}${sid}/`;
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) return [];
    const names = new Set(await FileSystem.readDirectoryAsync(dir));
    await cleanInterruptedCaptures(dir, names, now);
    const out: SessionMeta[] = [];
    for (const name of names) {
        if (!name.endsWith(".meta.json")) continue;
        let session: SessionMeta;
        try {
            session = JSON.parse(await FileSystem.readAsStringAsync(`${dir}${name}`));
        } catch {
            // A damaged manifest must not hide the rest of the recordings.
            continue;
        }
        if (!session || session.subject_id !== sid || typeof session.session_id !== "string"
            || !SAFE_ID.test(session.session_id) || name !== `${session.session_id}.meta.json`
            || typeof session.started_at !== "string" || typeof session.activity !== "string"
            || !Number.isFinite(session.n_samples) || !Number.isFinite(session.sample_rate_effective_hz)) continue;
        if (session.expires_at && Date.parse(session.expires_at) <= now) {
            await deleteSession(session);
            continue;
        }
        const { jsonl, meta } = sessionPaths(sid, session.session_id);
        if (names.has(`${session.session_id}.jsonl`)) {
            out.push({ ...session, path_jsonl: jsonl, path_meta: meta });
        }
    }
    return out.sort((a, b) => a.started_at.localeCompare(b.started_at));
}

export async function readSessionJsonl(meta: SessionMeta): Promise<ImuSample[]> {
    const { jsonl } = sessionPaths(meta.subject_id, meta.session_id);
    const raw = await FileSystem.readAsStringAsync(jsonl);
    return raw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as ImuSample);
}

/**
 * Share sheet nativo: no Expo Go não há Finder; AirDrop/Files é o único
 * caminho para tirar JSONL do device sem dev client.
 */
export async function exportSession(meta: SessionMeta): Promise<void> {
    const { jsonl } = sessionPaths(meta.subject_id, meta.session_id);
    const available = await Sharing.isAvailableAsync();
    if (!available) {
        throw new Error("Compartilhamento indisponível neste ambiente");
    }
    await Sharing.shareAsync(jsonl, {
        mimeType: "application/jsonl",
        dialogTitle: `Sessão ${meta.session_id}`,
        UTI: "public.json",
    });
}

export async function exportMeta(meta: SessionMeta): Promise<void> {
    const { meta: metaPath } = sessionPaths(meta.subject_id, meta.session_id);
    const available = await Sharing.isAvailableAsync();
    if (!available) {
        throw new Error("Compartilhamento indisponível neste ambiente");
    }
    await Sharing.shareAsync(metaPath, {
        mimeType: "application/json",
        dialogTitle: `Meta ${meta.session_id}`,
        UTI: "public.json",
    });
}
