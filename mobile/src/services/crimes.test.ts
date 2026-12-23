import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { resetMemory, resetSupabaseMock, setRpcHandler } from "../../test/preload-mocks";
import { flushPanicQueue, reportPanic, setPanicSyncActive } from "./crimes";

const queueKey = "saifen.panic.queue";

function online(): void {
    process.env.EXPO_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
}

function offline(): void {
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
}

describe("reportPanic", () => {
    beforeEach(() => {
        resetMemory();
        resetSupabaseMock();
        offline();
    });

    afterEach(() => {
        setPanicSyncActive(false);
        offline();
        resetSupabaseMock();
        resetMemory();
    });

    it("rejeita coordenadas inválidas", async () => {
        const result = await reportPanic({ lat: Number.NaN, lng: -46.63 });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.error, "invalid_coords");
    });

    it("enfileira offline quando o Supabase não está configurado", async () => {
        const result = await reportPanic({ lat: -23.55, lng: -46.63, crimeType: "roubo" });
        assert.equal(result.ok, true);
        if (result.ok) {
            assert.equal(result.queued, true);
            assert.equal(result.crime_type, "roubo");
            assert.match(result.bo_number, /^LOCAL-/);
        }
    });

    it("envia online e não deixa na fila", async () => {
        online();
        setRpcHandler(async () => ({
            data: {
                ok: true,
                id: 42,
                bo_number: "PANIC-abc",
                crime_type: "furto",
                period: "tarde",
            },
            error: null,
        }));
        const result = await reportPanic({ lat: -23.55, lng: -46.63, crimeType: "furto" });
        assert.deepEqual(result, {
            ok: true,
            id: 42,
            bo_number: "PANIC-abc",
            crime_type: "furto",
            period: "tarde",
            queued: false,
        });
    });

    it("propaga device_required sem enfileirar", async () => {
        online();
        setRpcHandler(async () => ({
            data: { ok: false, error: "device_required" },
            error: null,
        }));
        const result = await reportPanic({ lat: -23.55, lng: -46.63 });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.error, "device_required");
    });

    it("mantém o relato pendente durante o limite de envio", async () => {
        online();
        setRpcHandler(async () => ({
            data: { ok: false, error: "rate_limited", retry_after_sec: 90 },
            error: null,
        }));
        const result = await reportPanic({ lat: -23.55, lng: -46.63 });
        assert.ok(result.ok && result.queued);
        assert.equal(JSON.parse((await AsyncStorage.getItem(queueKey))!).length, 1);
    });

    it("enfileira erro de rede e flush esvazia a fila", async () => {
        online();
        setRpcHandler(async () => ({ data: null, error: { message: "boom" } }));
        const queued = await reportPanic({ lat: -23.55, lng: -46.63 });
        assert.equal(queued.ok, true);
        if (queued.ok) assert.equal(queued.queued, true);

        setRpcHandler(async () => ({
            data: { ok: true, id: 1, bo_number: "PANIC-ok", crime_type: "outros", period: "noite" },
            error: null,
        }));
        await flushPanicQueue();
        const again = await reportPanic({ lat: -23.56, lng: -46.64 });
        assert.equal(again.ok, true);
        if (again.ok) assert.equal(again.queued, false);
    });
    it("serializa envios offline e preserva a fila quando um flush precisa ser repetido", async () => {
        const first = { lat: -23.55, lng: -46.63 };
        const second = { lat: -23.56, lng: -46.64 };
        await Promise.all([reportPanic(first), reportPanic(second)]);

        online();
        const sent: number[] = [];
        let blocked = true;
        setRpcHandler(async (_fn: string, args: { p_lat: number }) => {
            sent.push(args.p_lat);
            const result = blocked && args.p_lat === second.lat
                ? { ok: false, error: "rate_limited" }
                : { ok: true, id: sent.length, bo_number: "PANIC-test" };
            return { data: result, error: null };
        });
        await flushPanicQueue();
        blocked = false;
        await Promise.all([flushPanicQueue(), flushPanicQueue()]);
        assert.deepEqual(sent, [first.lat, second.lat, second.lat]);
    });

    it("prioriza o relato atual, migra só o ID do aparelho e preserva o anterior", async () => {
        const device = "74da0367-bfb6-4bd8-b3cc-2397ae1b9f31";
        await AsyncStorage.setItem("saifen.profile", JSON.stringify({ device_id: device, status: "ready" }));
        await reportPanic({ lat: -23.5, lng: -46.6, crimeType: "furto" });
        assert.equal(await AsyncStorage.getItem("saifen.profile"), null);
        assert.equal(await AsyncStorage.getItem("saifen.subject_id"), null);
        online();
        const sent: string[] = [];
        setRpcHandler(async (_fn: string, args: { p_device_id: string; p_crime_type: string }) => {
            assert.equal(args.p_device_id, device);
            sent.push(args.p_crime_type);
            return { data: { ok: true, id: 4, bo_number: "PANIC-test" } };
        });
        const result = await reportPanic({ lat: -23.54, lng: -46.66, crimeType: "roubo" });
        assert.ok(result.ok && !result.queued);
        assert.deepEqual(sent, ["roubo"]);
        assert.equal(JSON.parse((await AsyncStorage.getItem(queueKey))!)[0].crime_type, "furto");
    });

    it("mantém hora e ID da fila antiga após perda da resposta e novo envio", async () => {
        online();
        const at = "2026-05-20T08:10:00.000Z";
        await AsyncStorage.setItem(queueKey, JSON.stringify([{
            lat: -23.55, lng: -46.63, at, device_id: "74da0367-bfb6-4bd8-b3cc-2397ae1b9f31", crime_type: "furto",
        }]));
        const ids: string[] = [];
        setRpcHandler(async (_fn: string, args: { p_event_id: string; p_occurred_at: string }) => {
            const stored = JSON.parse((await AsyncStorage.getItem(queueKey))!);
            assert.equal(stored[0].event_id, args.p_event_id);
            assert.equal(args.p_occurred_at, at);
            ids.push(args.p_event_id);
            if (ids.length === 1) throw new Error("response lost");
            return { data: { ok: true, duplicate: true, id: 7, bo_number: "PANIC-test" } };
        });
        await flushPanicQueue();
        await flushPanicQueue();
        assert.equal(ids.length, 2);
        assert.ok(ids[0] && ids[0] === ids[1]);
        assert.equal(await AsyncStorage.getItem(queueKey), null);
    });

    it("repete quando a rede volta e respeita retry_after_sec", async (t) => {
        t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
        online();
        let attempts = 0;
        setRpcHandler(async () => {
            attempts++;
            if (attempts === 1) throw new Error("offline");
            if (attempts === 2) return { data: { ok: false, error: "rate_limited", retry_after_sec: 15 } };
            return { data: { ok: true, id: 7, bo_number: "PANIC-test" } };
        });
        setPanicSyncActive(true);
        const result = await reportPanic({ lat: -23.5, lng: -46.6 });
        assert.ok(result.ok && result.queued);
        t.mock.timers.tick(5_000);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(attempts, 2);
        t.mock.timers.tick(14_999);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(attempts, 2);
        t.mock.timers.tick(1);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(attempts, 3);
        assert.equal(await AsyncStorage.getItem(queueKey), null);
    });

    it("mantém o limite por aparelho ao pausar, retomar e receber um novo relato", async (t) => {
        const now = Date.now();
        t.mock.timers.enable({ apis: ["setTimeout", "Date"], now });
        online();
        let attempts = 0;
        setRpcHandler(async () => {
            attempts++;
            if (attempts === 1) return { data: { ok: false, error: "rate_limited", retry_after_sec: 120 } };
            return { data: { ok: true, id: attempts, bo_number: "PANIC-test" } };
        });
        setPanicSyncActive(true);
        await reportPanic({ lat: -23.5, lng: -46.6 });
        const [stored] = JSON.parse((await AsyncStorage.getItem(queueKey))!);
        assert.equal(stored.retry_at_ms, now + 120_000);
        setPanicSyncActive(false);
        t.mock.timers.tick(30_000);
        setPanicSyncActive(true);
        await new Promise((resolve) => setImmediate(resolve));
        const next = await reportPanic({ lat: -23.51, lng: -46.61 });
        assert.ok(next.ok && next.queued);
        t.mock.timers.tick(89_999);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(attempts, 1);
        t.mock.timers.tick(1);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(attempts, 3);
        assert.equal(await AsyncStorage.getItem(queueKey), null);
    });
});
