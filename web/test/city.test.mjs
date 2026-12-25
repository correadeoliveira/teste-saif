import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { insideRing } from '../../src/map/points.js';
import { readWalks, walkingUrl } from '../../src/map/walkingRoute.js';
import { computeRiskScale, riskBand } from '../../src/map/riskScale.js';

const load = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const city = layer => load('../../shared/mobility/' + layer + '.json');

test('origem e destino são as únicas coordenadas enviadas ao perfil a pé', () => {
    const start = { lat: -23.55050002, lng: -46.63330, accuracy: 20, at: 5678 };
    const end = { lat: -23.543, lng: -46.642 };
    const url = new URL(walkingUrl(start, end));
    assert.equal(url.origin, 'https://routing.openstreetmap.de');
    assert.equal(url.pathname, '/routed-foot/route/v1/foot/-46.63330,-23.55050;-46.64200,-23.54300');
    assert.equal(url.searchParams.get('radiuses'), '100;100');
    assert.equal(url.searchParams.get('alternatives'), '2');
    assert.throws(() => walkingUrl(start, start));
    assert.throws(() => walkingUrl(start, { lat: 99, lng: 2 }));
});

test('trajeto Sé–República usa a geometria do OSRM, inclusive curvas, duração e vias', () => {
    const [walk] = readWalks(load('fixtures/se-republica.json'));
    assert.equal(walk.path.length, 57);
    assert.deepEqual(walk.path[0], [-23.550507, -46.633282]);
    assert.ok(walk.streets.includes('Rua Direita'));
    assert.equal(walk.meters, 1351.2);
    assert.equal(walk.minutes, 19);
});

test('rotas inválidas, motorizadas ou ausentes não viram linhas retas', () => {
    for (const bad of [null, {}, { code: 'NoRoute' }, { code: 'NoSegment' }]) {
        assert.throws(() => readWalks(bad));
    }
    const data = load('fixtures/se-republica.json');
    const route = data.routes[0];
    for (const change of [{ legs: [] }, { distance: 0 }, { duration: NaN },
        { geometry: { type: 'LineString', coordinates: [[3, 1], [3, -95]] } }]) {
        assert.throws(() => readWalks({ ...data, routes: [{ ...route, ...change }] }));
    }
    route.legs[0].steps[0].mode = 'driving';
    assert.throws(() => readWalks(data));
});

test('cadastros de paradas e apoio mantêm identificadores e coordenadas reais', () => {
    for (const name of ['bus', 'support']) {
        const { points, meta } = city(name);
        assert.equal(points.length, meta.count);
        assert.ok(meta.source.includes('GeoSampa'));
        assert.ok(points.length > (name === 'bus' ? 20000 : 120));
        const ids = new Set();
        for (const item of points) {
            const [lat, lng, id] = name === 'bus' ? item : [item.lat, item.lng, item.id];
            assert.ok(lat > -24.1 && lat < -23.2 && lng > -47 && lng < -46.2);
            assert.ok(id && id !== 'None' && !ids.has(id));
            ids.add(id);
        }
    }
});

test('os 96 atalhos ficam no distrito correspondente, inclusive no extremo sul', () => {
    const areas = city('districts').points;
    assert.equal(areas.length, 96);
    for (const item of areas) {
        assert.ok(insideRing(...item.center, item.ring), item.name);
    }
    assert.equal(areas.find(d => insideRing(-23.5505, -46.6333, d.ring)).name, 'SE');
    assert.equal(areas.find(d => insideRing(-23.884, -46.709, d.ring)).name, 'MARSILAC');
});

test('as quatro cores usam os quantis da fatia, sem inflar pesos nas áreas menos densas', () => {
    const { points } = load('../../shared/heatmaps/heatmap_points.json');
    const { cuts } = computeRiskScale(points);
    assert.equal(riskBand(cuts.min, cuts), 0);
    assert.equal(riskBand(cuts.p70, cuts), 1);
    assert.equal(riskBand(cuts.p90, cuts), 2);
    assert.equal(riskBand(cuts.p97, cuts), 3);
    assert.equal(computeRiskScale([]), null);
});
