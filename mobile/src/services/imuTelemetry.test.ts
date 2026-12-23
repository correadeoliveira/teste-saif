import assert from "node:assert/strict";
import test from "node:test";
import * as FileSystem from "expo-file-system/legacy";

import { windowSamples } from "./features";
import { createImuCapture } from "./imuMerge";
import { summarizeImuCapture } from "./imuQuality";
import {
    deleteSession, getSubjectId, listSessions, persistSession, readSessionJsonl, sessionPaths,
} from "./sessionStore";
import { logMotionAnalysis } from "./telemetry";
import { loadMotionModel } from "./modelLoader";
import { STANDARD_GRAVITY, type ImuSample } from "./types";

test("captura usa o relógio nativo e associa apenas gyro anterior e recente", () => {
    let now = 1000;
    const capture = createImuCapture(() => now);
    capture.gyroscope({ timestamp: 100, x: 1, y: 0, z: 0 });
    const first = capture.accelerometer({ timestamp: 100.02, x: 0, y: 0, z: 1 })!;
    now += 65;
    capture.gyroscope({ timestamp: 100.041, x: 2, y: 0, z: 0 });
    const next = capture.accelerometer({ timestamp: 100.04, x: 0, y: 0, z: 1 })!;
    assert.equal(first.t, 0);
    assert.equal(first.clock, "sensor");
    assert.equal(first.az, STANDARD_GRAVITY);
    assert.ok(Math.abs(next.t - 20) < 1e-6);
    assert.equal(next.delivery_ms, 65);
    assert.equal(next.gx, 1);
    assert.ok(Math.abs(next.gyro_age_ms! - 40) < 1e-6);
    assert.equal(capture.accelerometer({ timestamp: 100.12, x: 0, y: 0, z: 1 })?.gyro_age_ms, null);
    assert.equal(capture.accelerometer({ x: NaN, y: 0, z: 1 }), null);
    now += 100;
    const fallback = capture.accelerometer({ x: 0, y: 0, z: 1 });
    assert.equal(fallback?.seq, 4);
    assert.equal(fallback?.clock, "monotonic");
    assert.equal(fallback?.t, 165);
    assert.equal(fallback?.gyro_age_ms, null);
});

const point = (t: number, extra: Partial<ImuSample> = {}): ImuSample => ({
    t, ax: 0, ay: 0, az: STANDARD_GRAVITY, gx: 1, gy: 0, gz: 0,
    clock: "sensor", gyro_age_ms: 0, ...extra,
});

test("resumo separa lacuna, duplicação, reordenação e falta de gyro", () => {
    const samples = [0, 20, 20, 200, 190, 210].map((t, i) => point(t, {
        seq: i < 3 ? i : i + 1,
        delivery_ms: 20 * i,
        gyro_age_ms: i < 4 ? 10 : null,
    }));
    const quality = summarizeImuCapture(samples, 50);
    assert.equal(quality.gap_count, 1);
    assert.equal(quality.max_gap_ms, 180);
    assert.equal(quality.duplicate_timestamps, 1);
    assert.equal(quality.out_of_order_timestamps, 1);
    assert.equal(quality.sequence_gaps, 1);
    assert.equal(quality.gyro_coverage, 4 / 6);
    assert.equal(quality.gyro_age_p95_ms, 10);
    assert.equal(quality.accel_magnitude_p50_m_s2, STANDARD_GRAVITY);
    assert.ok(quality.dynamic_accel_rms_m_s2! < 1e-10);
    assert.equal(quality.gyro_magnitude_rms_rad_s, 1);
});

test("janelas respeitam lacunas, densidade, relógio e exigência do gyro", () => {
    const before = Array.from({ length: 100 }, (_, i) => point(i * 20));
    const after = Array.from({ length: 100 }, (_, i) => point(5000 + i * 20, { gyro_age_ms: null }));
    assert.deepEqual(windowSamples([...before, ...after]).map((w) => w[0].t), [0, 5000]);
    assert.deepEqual(windowSamples([...before, ...after], 2000, 0.5, 50, true).map((w) => w[0].t), [0]);
    assert.equal(windowSamples(before.map((s) => ({ ...s, t: s.t * 2 }))).length, 0);
    assert.equal(windowSamples(before.map((s, i) => i < 50 ? s : { ...s, clock: "monotonic" })).length, 0);
});

test("exporta JSONL e manifesto v2 sem incluir os caminhos locais", async () => {
    const [first, second] = await Promise.all([getSubjectId(), getSubjectId()]);
    assert.equal(first, second);
    assert.match(first, /^[\da-f-]{36}$/);
    const samples = [point(0, { seq: 0, delivery_ms: 0 }), point(20, { seq: 1, delivery_ms: 21 })];
    const saved = await persistSession({
        samples, startedAt: new Date(10000), endedAt: new Date(10001),
        activity: "sensor_test", label: "unlabeled",
    });
    const manifest = JSON.parse(await FileSystem.readAsStringAsync(saved.path_meta!));
    assert.equal(manifest.schema_version, 2);
    assert.equal(manifest.capture.timestamp_unit, "ms");
    assert.equal(manifest.capture.acceleration_unit, "m/s2");
    assert.equal(manifest.capture.quality.observed_hz, 50);
    assert.equal(manifest.capture.quality.delivery_jitter_p95_ms, 1);
    assert.equal(manifest.path_jsonl, undefined);
    assert.equal(manifest.path_meta, undefined);
    assert.deepEqual(await readSessionJsonl(saved), samples);
});

test("recupera, expira e exclui os dois arquivos preservando coletas legadas", async () => {
    const session = {
        samples: [point(0), point(20)], startedAt: new Date(1), endedAt: new Date(21),
        activity: "sensor_test", label: "unlabeled" as const, subjectId: "retention",
    };
    const first = await persistSession({ ...session, sessionId: "first" });
    const second = await persistSession({ ...session, sessionId: "second" });
    const oldManifest = JSON.parse(await FileSystem.readAsStringAsync(first.path_meta!));
    delete oldManifest.expires_at;
    await FileSystem.writeAsStringAsync(first.path_meta!, JSON.stringify(oldManifest));
    await FileSystem.writeAsStringAsync(first.path_meta!.replace("first", "corrupted"), "{");
    assert.equal((await listSessions("retention", 100)).length, 2);
    const [legacy] = await listSessions("retention", Date.parse(second.expires_at!));
    assert.equal(legacy.session_id, "first");
    assert.deepEqual(await readSessionJsonl(legacy), session.samples);
    assert.equal((await FileSystem.getInfoAsync(second.path_meta!)).exists, false);
    assert.equal((await FileSystem.getInfoAsync(second.path_jsonl!)).exists, false);
    await deleteSession(legacy);
    await deleteSession(legacy);
    assert.deepEqual(await listSessions("retention"), []);
    assert.equal((await FileSystem.getInfoAsync(first.path_meta!)).exists, false);
    assert.equal((await FileSystem.getInfoAsync(first.path_jsonl!)).exists, false);
});

test("descarta coleta habitual vazia sem criar manifesto ou JSONL", async (t) => {
    const info = t.mock.method(console, "info", () => {});
    const subjectId = "empty-test";
    const sessionId = "empty-session";
    await assert.rejects(persistSession({
        samples: [], startedAt: new Date(0), endedAt: new Date(10_000), subjectId, sessionId,
        activity: "sensor_test", label: "unlabeled", motionLabel: "normal_presumed",
    }), /Nenhuma amostra/);
    const { jsonl, meta } = sessionPaths(subjectId, sessionId);
    assert.equal((await FileSystem.getInfoAsync(jsonl)).exists, false);
    assert.equal((await FileSystem.getInfoAsync(meta)).exists, false);
    assert.deepEqual(JSON.parse(info.mock.calls[0].arguments[0]), {
        event: "imu_discard", reason: "empty", count: 0,
    });
});

test("análise registra qualidade, motivo de descarte ou score sem trilha bruta", (t) => {
    const info = t.mock.method(console, "info", () => {});
    logMotionAnalysis({ status: "insufficient_signal", n_windows: 0 }, 1, false, loadMotionModel(), []);
    logMotionAnalysis({ status: "expected", n_windows: 2, context: "walking", score: 0.51234 },
        1, false, loadMotionModel(), [point(0), point(20)]);
    const [empty, scored] = info.mock.calls.map((call) => JSON.parse(call.arguments[0]));
    assert.equal(empty.discard, "empty");
    assert.equal(scored.quality.observed_hz, 50);
    assert.equal(scored.score, 0.512);
    assert.doesNotMatch(JSON.stringify(scored), /"ax"|"subject_id"|"session_id"|"samples"/);
});

test("limpa gravações interrompidas pelo mtime sem tocar em pares legados ou em coleta recente", async (t) => {
    const dayMs = 86_400_000;
    const started = Date.now();
    const clock = t.mock.method(Date, "now", () => started);
    const subjectId = "interrupted-test";
    const { dir, jsonl, meta } = sessionPaths(subjectId, "interrupted");
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const legacy = await persistSession({
        samples: [point(0)], startedAt: new Date(started), endedAt: new Date(started),
        activity: "sensor_test", label: "unlabeled", subjectId, sessionId: "legacy",
    });
    const manifest = JSON.parse(await FileSystem.readAsStringAsync(legacy.path_meta!));
    delete manifest.expires_at;
    await FileSystem.writeAsStringAsync(legacy.path_meta!, JSON.stringify(manifest));
    const interrupted = [jsonl, meta + ".tmp", dir + "raw.jsonl", dir + "stale.meta.json"];
    for (const path of interrupted) await FileSystem.writeAsStringAsync(path, "{}");
    await FileSystem.writeAsStringAsync(dir + "other.txt", "keep");
    await listSessions(subjectId, started + 29 * dayMs);
    for (const path of interrupted) assert.equal((await FileSystem.getInfoAsync(path)).exists, true);
    clock.mock.mockImplementation(() => started + 31 * dayMs);
    await FileSystem.writeAsStringAsync(dir + "recent.jsonl", "{}");
    const remaining = await listSessions(subjectId);
    assert.deepEqual(remaining.map((s) => s.session_id), ["legacy"]);
    for (const path of interrupted) assert.equal((await FileSystem.getInfoAsync(path)).exists, false);
    assert.equal((await FileSystem.getInfoAsync(dir + "recent.jsonl")).exists, true);
    assert.equal((await FileSystem.getInfoAsync(dir + "other.txt")).exists, true);
});
