import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import inventory from "../../../shared/heatmaps/heatmap_points.json";
import { computeRiskScale, riskBand } from "../../../src/map/riskScale.js";
import { resetSupabaseMock, setRpcHandler } from "../../test/preload-mocks";
import { setExpoGo } from "../../test/shims/expo-go.cjs";
import { resetMock, setMock } from "../../test/shims/expo-location.cjs";
import { scheduled, setStatus } from "../../test/shims/expo-notifications.cjs";
import { loadZoneGrid, setBundledHeatmap } from "./heatmap";
import { classifyHotspotDensity } from "./zone";
import { evaluateCoords, getZoneSnapshot, handleLocationSample, subscribeZone } from "./zoneEngine";
import { getMonitorMode, refreshMonitorPermissions, startZoneMonitor, stopZoneMonitor } from "./zoneMonitor";

const critical = { data: { nearby_count: 22, max_density: 0.77, level: "critical" } };
process.env.EXPO_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "test-key";

afterEach(() => {
    resetSupabaseMock();
    setExpoGo(true);
    resetMock();
    setStatus("granted");
    scheduled.length = 0;
});

test("retoma em uso quando perde a permissão Sempre e recupera uma tarefa parada sem novo pedido", async () => {
    setExpoGo(false);
    let prompts = 0;
    let running = true;
    let allowed = true;
    let watchers = 0;
    let starts = 0;
    setMock("permission", () => ({ status: "granted", granted: true }));
    setMock("available", () => true);
    setMock("requestBackground", () => { prompts++; return { status: "granted" }; });
    setMock("background", () => ({ granted: allowed }));
    setMock("running", () => running);
    setMock("start", () => { starts++; running = true; });
    setMock("stop", () => { running = false; });
    setMock("watch", () => { watchers++; return { remove() { watchers--; } }; });

    assert.equal(await startZoneMonitor(), "background");
    running = false;
    await refreshMonitorPermissions();
    assert.equal(starts, 1);
    assert.equal(getMonitorMode(), "background");
    allowed = false;
    await refreshMonitorPermissions();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(running, false);
    assert.equal(getMonitorMode(), "foreground");
    assert.equal(watchers, 1);
    await refreshMonitorPermissions();
    assert.equal(watchers, 1);
    allowed = true;
    await refreshMonitorPermissions();
    assert.equal(getMonitorMode(), "background");
    assert.equal(watchers, 0);
    assert.equal(prompts, 1);
    await stopZoneMonitor();
});

test("o monitor distingue GPS ativo de notificações negadas e revalida na retomada", async () => {
    setStatus("denied");
    setMock("permission", () => ({ status: "granted", granted: true }));
    setMock("watch", () => ({ remove() {} }));
    assert.equal(await startZoneMonitor(), "sem permissão");
    setStatus("granted");
    await refreshMonitorPermissions();
    assert.equal(getMonitorMode(), "foreground");
    await stopZoneMonitor();
});

test("ausência de cobertura da RPC ou do cache fica indisponível", async () => {
    setRpcHandler(async () => ({ data: { level: "unknown", max_density: 0, nearby_count: 0 } }));
    assert.equal((await evaluateCoords(-23.55, -46.63)).level, "unknown");
    resetSupabaseMock();
    assert.equal((await evaluateCoords(-23.55, -46.63)).level, "unknown");
});

test("o KDE publicado classifica cada peso na mesma faixa do mapa e reutiliza os cortes", async (t) => {
    t.after(() => setBundledHeatmap({}));
    setBundledHeatmap(inventory);
    const { points, cuts } = await loadZoneGrid();
    assert.ok(cuts);
    assert.equal((await loadZoneGrid()).cuts, cuts);
    const scale = computeRiskScale(inventory.points);
    const levels = ["low", "medium", "high", "critical"];
    assert.equal(points.length, inventory.count);
    for (const [, , weight] of points) {
        assert.equal(classifyHotspotDensity(weight, cuts), levels[riskBand(weight, scale.cuts)]);
    }
});

test("zona offline usa o máximo de 250 m com quantis globais, a RPC mantém o contrato SQL", async (t) => {
    t.after(() => setBundledHeatmap({}));
    const meta = { generator: "saifen_pipeline", crime_type: "all", period: "all",
        name: "kde", weight: "relative_kde", municipality_ibge: "3550308" };
    const points = Array.from({ length: 101 }, (_, i) => [-23.4 - i * 0.005, -46.67, i / 1000]);
    setBundledHeatmap({ meta, points, count: points.length });
    const [lat, lng] = points[97];
    const local = await evaluateCoords(lat + 0.001, lng);
    assert.equal(local.source, "hotspots");
    assert.equal(local.maxDensity, 0.097);
    assert.equal(local.level, "critical");
    assert.equal((await evaluateCoords(0, 0)).level, "unknown");
    setRpcHandler(async () => ({ data: { nearby_count: 0, max_density: 0.097, level: "low" } }));
    const remote = await evaluateCoords(lat, lng);
    assert.equal(remote.source, "supabase");
    assert.equal(remote.level, "low");
});

test("resposta lenta e GPS antigo não revertem o HUD nem duplicam alertas", async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    setRpcHandler(async (_name: string, args: { p_lat: number }) => {
        if (args.p_lat === -23.55) await slow;
        return critical;
    });
    const fix = { lat: -23.55, lng: -46.63, accuracy: 10, timestamp: Date.now() - 10_000 };
    const first = handleLocationSample(fix);
    await handleLocationSample({ ...fix, lat: -23.56, timestamp: fix.timestamp + 1_000 });
    release();
    await first;
    await handleLocationSample({ ...fix, lat: -23.57, timestamp: fix.timestamp - 90_000 });
    assert.equal(getZoneSnapshot()?.lat, -23.56);
    assert.equal(scheduled.length, 1);
});

test("o cooldown mede o último alerta entregue, mesmo com atualizações contínuas", async (t) => {
    const start = Date.now() + 1_000;
    t.mock.timers.enable({ apis: ["Date"], now: start });
    setRpcHandler(async () => ({ data: { nearby_count: 2, max_density: 0.1, level: "low" } }));
    const fix = { lat: -23.5, lng: -46.6, accuracy: 10, timestamp: start };
    await handleLocationSample(fix);
    setRpcHandler(async () => critical);
    for (let i = 1; i <= 101; i++) {
        t.mock.timers.tick(15_000);
        await handleLocationSample({ ...fix, lat: fix.lat + 0.0005 * i, timestamp: Date.now() });
    }
    assert.equal(scheduled.length, 2);
});

test("o HUD expira a posição se o aparelho deixa de enviar GPS", async (t) => {
    const now = Date.now() + 86_400_000;
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
    setRpcHandler(async () => critical);
    const levels: (string | null)[] = [];
    const unsubscribe = subscribeZone((value) => levels.push(value?.level ?? null));
    const fix = { lat: -23.5, lng: -46.6, accuracy: 10, timestamp: now };
    await handleLocationSample(fix);
    t.mock.timers.tick(30_000);
    await handleLocationSample({ ...fix, timestamp: Date.now() });
    t.mock.timers.tick(30_000);
    assert.equal(getZoneSnapshot()?.level, "critical");
    t.mock.timers.tick(30_000);
    assert.equal(getZoneSnapshot(), null);
    assert.deepEqual(levels, [null, "critical", "critical", null]);
    unsubscribe();
});
