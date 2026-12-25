import assert from "node:assert/strict";
import test from "node:test";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { resetMemory, resetSupabaseMock, setRpcHandler } from "../../test/preload-mocks";
import { loadCachedHotspots, loadHeatmap, loadZoneGrid, setBundledHeatmap } from "./heatmap";
import { classifyFromHotspots } from "./zone";

test("primeira abertura offline usa só a fatia geral do pipeline para a zona", async (t) => {
    t.after(() => { setBundledHeatmap({}); resetMemory(); });
    t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
    const meta = { generator: "saifen_pipeline", crime_type: "all", period: "all" };
    const slice = { meta, count: 1, points: [[-23.55, -46.63, 0.9]] };
    for (const invalid of [{ ...slice, count: 2 }, { ...slice, points: [[-111, 5, 0.9]] },
        { ...slice, meta: { ...meta, period: "noite" } }, { ...slice, meta: { ...meta, generator: "demo" } },
        { ...slice, meta: { ...meta, municipality_ibge: "3304557" } }]) {
        setBundledHeatmap(invalid);
        assert.deepEqual(await loadCachedHotspots(), []);
    }
    setBundledHeatmap(slice);
    assert.deepEqual(await loadCachedHotspots(), slice.points);
    assert.equal((await loadHeatmap()).source, "static");
    assert.equal((await loadHeatmap("furto")).source, "unavailable");
});

test("a fatia municipal embarcada substitui o cache v3 anterior mesmo antes da carga inicial", async (t) => {
    t.after(() => { setBundledHeatmap({}); resetMemory(); });
    t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
    const old = { origin: "static", points: [[-23.55, -46.63, 1]] };
    await AsyncStorage.setItem("saifen.hotspots.v3.all", JSON.stringify(old));
    assert.deepEqual(await loadCachedHotspots(), old.points);
    const meta = { generator: "saifen_pipeline", crime_type: "all", period: "all",
        name: "kde", weight: "relative_kde", municipality_ibge: "3550308" };
    const points = [[-23.75, -46.71, 0.02], [-23.55, -46.63, 0.02]];
    setBundledHeatmap({ meta, points, count: points.length });
    assert.deepEqual(await loadCachedHotspots(), points);
    assert.equal((await loadZoneGrid()).cuts, undefined, "flat weights cannot trigger percentile alerts");
    const loaded = await loadHeatmap();
    assert.equal(loaded.source, "static");
    assert.deepEqual(loaded.points, points);
});

test("heatmap usa RPC, estático e cache de origem verificada sem inventar pontos", async (t) => {
    const previous = { ...process.env };
    t.after(() => {
        for (const name of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "EXPO_PUBLIC_SHARED_BASE"]) {
            if (previous[name] === undefined) delete process.env[name];
            else process.env[name] = previous[name];
        }
        resetMemory();
        resetSupabaseMock();
    });

    process.env.EXPO_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "test-key";
    process.env.EXPO_PUBLIC_SHARED_BASE = "http://localhost/shared";
    const point = [-23.55, -46.63, 0.9];
    let online = true;
    const fetch = t.mock.method(globalThis, "fetch", async () => online
        ? Response.json({ meta: { crime_type: "all", period: "all" }, count: 1, points: [point] })
        : new Response(null, { status: 503 }));
    setRpcHandler(async () => ({
        data: {
            type: "FeatureCollection",
            metadata: { crime_type: "all", count: 1 },
            features: [{
                geometry: { type: "Polygon", coordinates: [[[-46.64, -23.56],
                    [-46.62, -23.56], [-46.62, -23.54], [-46.64, -23.54], [-46.64, -23.56]]] },
                properties: { density: 0.8 },
            }],
        },
        error: null,
    }));

    assert.equal((await loadHeatmap()).source, "supabase");
    assert.equal(fetch.mock.callCount(), 0);

    resetSupabaseMock();
    assert.equal((await loadHeatmap()).source, "static");
    online = false;
    const cached = await loadHeatmap();
    assert.equal(cached.source, "cache");
    assert.equal(cached.origin, "static");
    assert.deepEqual(await loadCachedHotspots(), [point]);

    await AsyncStorage.setItem("saifen.hotspots.v3.all",
        JSON.stringify({ origin: "static", points: [[200, 0, 0.3]] }));
    const missing = await loadHeatmap();
    assert.equal(missing.source, "unavailable");
    assert.deepEqual(missing.points, []);
    assert.deepEqual(await loadCachedHotspots(), []);
});

test("hotspots de demonstração do cache legado não entram na zona", async () => {
    try {
        await AsyncStorage.setItem("saifen.hotspots.v1", JSON.stringify([[-23.55, -46.63, 1]]));
        await AsyncStorage.setItem("saifen.hotspots.v2.all", JSON.stringify({ origin: "static", points: [[-23.55, -46.63, 1]] }));
        assert.deepEqual(await loadCachedHotspots(), []);
    } finally {
        resetMemory();
    }
});

test("reutiliza a carga concorrente e conserva pontos críticos fora dos primeiros 600", async (t) => {
    const previous = process.env.EXPO_PUBLIC_SHARED_BASE;
    t.after(() => {
        if (previous === undefined) delete process.env.EXPO_PUBLIC_SHARED_BASE;
        else process.env.EXPO_PUBLIC_SHARED_BASE = previous;
        resetMemory();
    });
    process.env.EXPO_PUBLIC_SHARED_BASE = "http://localhost/shared";
    const points = Array.from({ length: 600 }, () => [-23.55, -46.63, 1]);
    points.push([-23.58, -46.66, 0.88], [-23.5, -46.7, 0.1]);
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
        meta: { crime_type: "all", period: "all" }, count: points.length, points,
    }));
    const [one, two] = await Promise.all([loadHeatmap(), loadHeatmap()]);
    assert.equal(one, two);
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    assert.equal((await loadHeatmap()).source, "cache");
    const cached = await loadCachedHotspots();
    assert.equal(cached.length, points.length);
    assert.equal(classifyFromHotspots(-23.58, -46.66, cached), "critical");
    assert.equal(classifyFromHotspots(-23.5, -46.7, cached), "low");
    assert.equal((await loadZoneGrid()).cuts, undefined);
});

test("o cache estático preserva a escala do KDE municipal e recalcula os quantis offline", async (t) => {
    const previous = process.env.EXPO_PUBLIC_SHARED_BASE;
    t.after(() => {
        if (previous === undefined) delete process.env.EXPO_PUBLIC_SHARED_BASE;
        else process.env.EXPO_PUBLIC_SHARED_BASE = previous;
        resetMemory();
    });
    process.env.EXPO_PUBLIC_SHARED_BASE = "http://localhost/shared";
    const meta = { generator: "saifen_pipeline", crime_type: "all", period: "all",
        name: "kde", weight: "relative_kde", municipality_ibge: "3550308" };
    const points = Array.from({ length: 101 }, (_, i) => [-23.4 - i * 0.005, -46.67, i / 1000]);
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ meta, points, count: points.length }));
    assert.equal((await loadHeatmap()).source, "static");
    const key = "saifen.hotspots.v3.all";
    const cached = JSON.parse((await AsyncStorage.getItem(key))!);
    await AsyncStorage.setItem(key, JSON.stringify({ ...cached, cuts: { p70: 0, p90: 0, p97: 0 } }));
    fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    assert.equal((await loadHeatmap()).source, "cache");
    assert.deepEqual((await loadZoneGrid()).cuts, { p70: 0.07, p90: 0.09, p97: 0.097 });
});
