import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { densityField } from '../../src/map/densityField.js';
import { assessWalk, compareWalks, chooseVia, routeContext, pedestrianLookup } from '../../src/map/routeExposure.js';
import { departureMinute, planWalk } from '../../src/map/routePlanner.js';
import { walkingUrl, readWalks, checkEndpoints } from '../../src/map/walkingRoute.js';
import { paintZones, zoneTone } from '../../src/map/heatZones.js';

const json = file => JSON.parse(readFileSync(new URL(file + '.json', import.meta.url)));
const survey = json('../../shared/mobility/counts_sp');
const general = json('../../shared/heatmaps/heatmap_points');
const grid = json('../../shared/heatmaps/heatmap_grid');
const real = routeContext({ grid, general, survey, lights: json('../../shared/mobility/lighting'),
    stops: json('../../shared/mobility/bus'), zones: json('../../shared/mobility/walk_od') });
const [se] = readWalks(json('fixtures/se-republica'));
const [via] = readWalks(json('fixtures/se-republica-via'), 2);
const start = { lat: -23.55050, lng: -46.63330 }, end = { lat: -23.543, lng: -46.642 };
const context = {
    density: () => 0.05, high: 0.1, lamp: () => false, passages: () => null, stops: [],
};
const direct = { path: [[0, 0], [0, 0.005], [0, 0.01]], seconds: 780, meters: 1020 };
const alternative = { path: [[0, 0], [0.001, 0.002], [0.001, 0.008], [0, 0.01]], seconds: 840, meters: 1080 };

test('grade municipal lê centros, interpola e rejeita mistura de execuções', () => {
    const tile = { ...grid, width: 2, height: 2, bbox: [0, 0, 2, 2], scale: 100,
        values: [10, 30, 50, 70], nearest_m: [0, 500, 1, 4] };
    const sample = densityField(tile, general);
    assert.equal(sample(0.5, 0.5), 0.1);
    assert.equal(sample(1.5, 0.5), 0.5);
    assert.equal(sample(1, 1), 0.4);
    assert.equal(sample(0, 2), 0.3);
    assert.equal(sample(2.0001, 2), null);
    for (const key of ['source_sha256', 'version', 'normalization', 'bandwidth_m', 'incident_count']) {
        assert.throws(() => densityField({ ...tile, meta: { ...tile.meta, [key]: 'bad' } }, general));
    }
    assert.throws(() => densityField({ ...tile, values: [] }, general));
    const masked = densityField({ ...tile, values: [0, -1, -2, 50], nearest_m: [1, 2000, -2, 501] }, general);
    assert.equal(masked(0.5, 0.5), 0);
    for (const point of [[0.5, 1.5], [1.5, 0.5], [1.5, 1.5]]) assert.equal(masked(...point), null);
});

test('o caminho de menor exposição pode ser mais longo, independente da ordem do roteador', () => {
    const paths = readWalks(json('fixtures/arnaldo-angelica'));
    for (const options of [paths, [...paths].reverse()]) {
        const result = compareWalks(options, real, 480);
        assert.equal(result.reason, 'lower');
        assert.equal(result.options[0].meters, 1317.7);
        assert.equal(result.options[result.recommended].meters, 1322.9);
        assert.ok(result.options[1].meanDensity < result.options[0].meanDensity);
    }
});

test('iluminação, contagens e BOs podem mudar a ordem de forma independente', () => {
    const paths = [direct, alternative];
    assert.equal(compareWalks(paths, context, 480).recommended, 0);
    const bright = { ...context, lamp: ([lat]) => lat > 0.0005 };
    assert.equal(compareWalks(paths, bright, 1320).recommended, 1);
    const busy = { ...context, passages: ([lat]) => lat > 0.00005 ? 1500 : null };
    assert.equal(compareWalks(paths, busy, 480).recommended, 1);
    const hot = { ...context, density: lat => lat > 0.0002 ? 0.01 : 0.4 };
    assert.equal(compareWalks(paths, hot, 840).recommended, 1);
    assert.equal(assessWalk(direct, hot, 480).highMeters, direct.meters);
    assert.ok(assessWalk(alternative, bright, 1320).cost < assessWalk(alternative, bright, 840).cost);
});

test('amostragem por metros inclui interiores e resiste a variações de número de vértices', () => {
    const area = { ...context, density: (_, lng) => lng > 0.003 && lng < 0.007 ? 0.7 : 0.01 };
    const sparse = assessWalk({ ...direct, path: [[0, 0], [0, 0.01]] }, area, 480);
    const dense = assessWalk({ ...direct, path: Array.from({ length: 101 }, (_, i) => [0, i / 10000]) }, area, 480);
    assert.ok(sparse.highMeters > 385 && sparse.highMeters < 430);
    assert.ok(Math.abs(dense.highMeters - sparse.highMeters) < 20);
});

test('sem cobertura não recomenda, e exclui laços, duplicatas e desvios excessivos', () => {
    const incomplete = { ...context, density: lat => lat > 0 ? null : 0.8 };
    const rank = compareWalks([direct, alternative], incomplete, 480);
    assert.equal(rank.reason, 'coverage');
    assert.equal(rank.recommended, 0);
    assert.equal(rank.options[1].meanDensity, null);
    assert.equal(compareWalks([direct, alternative], null, 0).reason, 'unavailable');
    const loop = { ...direct, path: [...direct.path.slice(0, 2), [0.001, 0.005], ...direct.path.slice(1)], meters: 1200 };
    const excessive = { ...alternative, meters: 1450 };
    assert.equal(compareWalks([direct, direct, loop, excessive], context, 0).reason, 'single');
});

test('as rotas recusam contagens de veículos, passageiros ou fontes sem identificação', () => {
    const inputs = { grid, general, survey, lights: json('../../shared/mobility/lighting'),
        stops: json('../../shared/mobility/bus') };
    for (const kind of ['cars', 'station_entries', undefined]) {
        const meta = { ...survey.meta, kind };
        assert.throws(() => pedestrianLookup({ ...survey, meta }), /pedestres/);
        assert.throws(() => routeContext({ ...inputs, zones: { meta, zones: [] } }), /a pé/);
    }
});

test('contagens de 2026 só valem no eixo e turno medidos, sem imputar a rua transversal', () => {
    const first = survey.sites[0];
    const [[a, b]] = first.axes;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const passes = pedestrianLookup(survey);
    const dx = (b[1] - a[1]) * 102050, dy = (b[0] - a[0]) * 110750;
    const along = { dx, dy, length: Math.hypot(dx, dy) };
    assert.equal(passes(mid, along, 419), null);
    assert.equal(passes(mid, along, 420), first.morning / 3);
    assert.equal(passes(mid, along, 599), first.morning / 3);
    assert.equal(passes(mid, along, 600), null);
    assert.equal(passes(mid, along, 1020), first.evening / 3);
    assert.equal(passes(mid, along, 1200), null);
    assert.equal(passes(mid, { dx: -dy, dy: dx, length: along.length }, 480), null);
    assert.equal(passes([mid[0] + 0.001, mid[1]], along, 480), null);
    assert.equal(pedestrianLookup({ ...survey, sites: [{ ...first, axes: [] }] })(mid, along, 480), null);
    const passage = assessWalk({ ...direct, path: [a, b], seconds: 120 }, { ...context, passages: passes }, 480);
    assert.equal(passage.flowMeters, direct.meters);
    const regular = assessWalk(se, real, 480);
    assert.ok(regular.activity > 0 && regular.activityCoverage > 0);
    assert.equal(regular.cost, assessWalk(se, { ...real, activity: () => 1e5 }, 480).cost);
    assert.equal(departureMinute('', new Date('2026-04-10T10:33:00Z')), 453);
    assert.equal(departureMinute('16:30'), 990);
});

test('a busca de desvio usa uma parada pública e aguarda o caminho completo validado', async () => {
    const stop = chooseVia(se, real, 480);
    assert.ok(real.stops.some(([lat, lng]) => lat === stop.lat && lng === stop.lng));
    const url = new URL(walkingUrl(start, end, stop));
    assert.equal(url.searchParams.get('radiuses'), '100;40;100');
    assert.equal(url.searchParams.get('continue_straight'), 'true');
    assert.equal(url.pathname.split(';').length, 3);
    const controller = new AbortController();
    const args = { start, end, signal: controller.signal, departure: 480, loadContext: async () => real };
    const calls = [];
    const response = await planWalk({ ...args, request: async (a, b, _, point) => {
        calls.push(point);
        return point ? [via] : [se];
    } });
    assert.deepEqual(calls, [undefined, stop]);
    assert.equal(response.options.length, 2);
    assert.equal(response.reason, 'shortest');
    const failed = await planWalk({ ...args, request: async (a, b, _, point) => {
        if (point) throw new Error('offline');
        return [se];
    } });
    assert.equal(failed.reason, 'single');
    assert.deepEqual(failed.options[0].path, se.path);
    const unavailable = await planWalk({ ...args, loadContext: async () => { throw new Error('no grid'); },
        request: async () => [se] });
    assert.equal(unavailable.reason, 'unavailable');
});

test('as manchas de calor mantêm a forma ao arrastar ou ampliar a mesma região', () => {
    const shape = (x, radius) => {
        const pixels = new Uint8ClampedArray(80 * 80 * 4);
        paintZones(pixels, 80, 80, [{ x, y: 40, radius, tone: 0.85 }]);
        return dx => pixels.slice((40 * 80 + x + dx) * 4, (40 * 80 + x + dx + 1) * 4);
    };
    const a = shape(20, 15), b = shape(45, 15), zoom = shape(40, 30);
    for (let x = 0; x <= 16; x++) {
        assert.deepEqual(a(x), b(x));
        assert.deepEqual(a(x), zoom(x * 2));
    }
    assert.ok(a(0)[3] > 0 && a(15)[3] === 0);
    assert.ok(zoneTone(0.3, { p70: 0.4, p90: 0.6, p97: 0.8 }) < 0.35);
});

test('a alternativa independe de vértices intermediários na linha reta', () => {
    const sparse = { ...direct, path: [direct.path[0], direct.path.at(-1)] };
    const hot = { ...context, density: lat => lat > 0.0002 ? 0.01 : 0.4 };
    assert.equal(compareWalks([sparse, alternative], hot, 840).recommended, 1);
});

test('ajuste à via preserva a distância até os toques e rejeita extremos incompatíveis', () => {
    const [adjusted] = checkEndpoints([se], { ...start, lat: start.lat + 0.0005 }, end);
    assert.ok(adjusted.startGap > 50 && adjusted.startGap < 60);
    assert.throws(() => checkEndpoints([se], { ...start, lat: start.lat + 0.002 }, end));
});

test('cancelar não fica esperando por dado municipal pendente', async () => {
    const controller = new AbortController();
    const plan = planWalk({ start, end, signal: controller.signal, departure: 480,
        request: async () => [se], loadContext: () => new Promise(() => {}) });
    controller.abort();
    await assert.rejects(plan, /cancelada/);
});
