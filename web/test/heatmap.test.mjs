import assert from 'node:assert/strict';
import test from 'node:test';
import { HeatmapLoader, loadSelection, nearestSample } from '../../shared/web/heatmap-loader.js';
import { CrimeMap } from '../src/map/CrimeMap.js';

const point = [-23.55, -46.63, 0.5];
const response = (crime_type = 'all', period = 'all', points = [point]) =>
    Response.json({ meta: { crime_type, period }, points, count: points.length });

test('validates the requested slice and shares cached fallback requests', async (t) => {
    const urls = [];
    t.mock.method(globalThis, 'fetch', async (url) => {
        urls.push(url);
        if (url.endsWith('__noite.json')) return response('furto', 'tarde');
        if (url.endsWith('__furto.json')) return response('furto', 'all', [[-91, 0, 0]]);
        return response();
    });
    const loader = new HeatmapLoader();
    const slice = await loader.loadPoints('furto', 'noite');
    assert.equal(slice.crimeType, 'all');
    assert.equal(slice.period, 'all');
    assert.equal(await loader.loadPoints(), slice);
    assert.equal(urls.length, 3);
    loader.invalidate();
    await loader.loadPoints();
    assert.equal(urls.length, 4);
});

test('retries after malformed JSON or inaccurate counts', async (t) => {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        if (calls === 1) return new Response('{');
        if (calls === 2) {
            return Response.json({ meta: { crime_type: 'all', period: 'all' }, points: [point], count: 0 });
        }
        return response();
    });
    const loader = new HeatmapLoader();
    await assert.rejects(loader.loadPoints(), /unavailable/);
    await assert.rejects(loader.loadPoints(), /unavailable/);
    assert.deepEqual((await loader.loadPoints()).points, [point]);
});

test('a slow failure cannot overwrite a newer web map selection', async () => {
    const original = globalThis.document;
    let rejectOld;
    const old = new Promise((resolve, reject) => { rejectOld = reject; });
    const map = new CrimeMap();
    const shown = [];
    globalThis.document = { dispatchEvent: (event) => shown.push(event.detail) };
    map.heatLayer = { setLatLngs() {} };
    map._heatmapLoader = {
        loadPoints: (type) => type === 'all'
            ? old
            : Promise.resolve({ points: [point], count: 1, crimeType: type, period: 'all' }),
    };
    try {
        const earlier = map.loadRealHeatmap();
        await map.loadRealHeatmap('furto');
        rejectOld(new Error('simulated unavailable artifact'));
        assert.equal((await earlier).source, 'stale');
        assert.deepEqual(shown.map((event) => event.crimeType), ['furto']);
    } finally {
        if (original === undefined) delete globalThis.document;
        else globalThis.document = original;
    }
});

test('multi-select uses each selected type and period and the peak per location', async (t) => {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url) => {
        const [, type, period] = url.split('/').at(-1).replace('.json', '').split('__');
        calls.push([type, period]);
        return response(type, period, [
            [-23.5, -46.6, type === 'furto' ? 0.4 : 0.8],
            [-23.6, -46.6, period === 'noite' ? 0.6 : 0.2],
        ]);
    });
    const loader = new HeatmapLoader();
    const selected = await loadSelection(loader, ['roubo', 'furto'], ['noite', 'tarde']);
    assert.equal(selected.composite, true);
    assert.equal(selected.period, 'tarde+noite');
    assert.equal(selected.crimeType, 'furto+roubo');
    assert.deepEqual(selected.points, [[-23.5, -46.6, 0.8], [-23.6, -46.6, 0.6]]);
    assert.equal(calls.length, 4);
    const nighttime = await loadSelection(loader, 'all', 'noite');
    assert.equal(nighttime.period, 'noite');
    assert.equal(nighttime.crimeType, 'all');
    assert.deepEqual(calls.at(-1), ['outros', 'noite']);
});

test('a missing slice widens the selection visibly and never adds the fallback twice', async (t) => {
    t.mock.method(globalThis, 'fetch', async (url) => {
        if (url.endsWith('__furto__noite.json')) return response('furto', 'noite');
        if (url.endsWith('heatmap_points.json')) return response();
        return new Response('', { status: 404 });
    });
    const slice = await loadSelection(new HeatmapLoader(), ['furto', 'roubo'], ['noite']);
    assert.equal(slice.fallback, true);
    assert.equal(slice.crimeType, 'all');
    assert.equal(slice.period, 'all');
    assert.deepEqual(slice.points, [point]);
});

test('distance, zero weight and absence of samples are distinct', () => {
    const map = { distance: (_, [lat]) => lat * 100 };
    assert.deepEqual(nearestSample([[3, 0, 0.5], [2, 0, 0]], [0, 0], map), { weight: 0, distance: 200 });
    assert.equal(nearestSample([[6, 0, 1]], [0, 0], map), null);
    assert.equal(nearestSample([], [0, 0], map), null);
});
