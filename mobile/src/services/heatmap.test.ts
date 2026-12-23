import assert from "node:assert/strict";
import test from "node:test";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { resetMemory, resetSupabaseMock, setRpcHandler } from "../../test/preload-mocks";
import { loadCachedHotspots, loadHeatmap } from "./heatmap";
import { classifyFromHotspots } from "./zone";

test("heatmap usa RPC, estático, cache com origem e demonstração nessa ordem", async (t) => {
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
    assert.equal((await loadHeatmap()).source, "fallback");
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
});
