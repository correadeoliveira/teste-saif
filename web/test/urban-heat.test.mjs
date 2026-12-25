import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { lightingOverview } from '../../shared/web/lighting.js';
import { crimeZoneMix, paintZones, RAMPS } from '../../src/map/heatZones.js';
import { activityTone, indexZones, observation, zoneAt } from '../../src/map/walkingZones.js';

const load = name => JSON.parse(readFileSync(new URL('../../shared/mobility/' + name + '.json', import.meta.url)));
const walking = load('walk_od');
const { zones } = walking;

test('a mancha de risco permanece contínua até o distrito e só dá lugar às zonas no detalhe', () => {
    for (const zoom of [9, 11, 12, 13, 14]) assert.equal(crimeZoneMix(zoom), 0);
    assert.equal(crimeZoneMix(15), 0.5);
    for (const zoom of [16, 17, 18]) assert.equal(crimeZoneMix(zoom), 1);
    for (let zoom = 14; zoom < 16; zoom += 0.125) {
        assert.ok(crimeZoneMix(zoom) < crimeZoneMix(zoom + 0.125));
    }
});

test('a grade visível contém todas as posições ILUME sem o corte dos antigos marcadores', () => {
    const inventory = load('lighting');
    const cells = lightingOverview(inventory);
    assert.equal(cells.reduce((sum, cell) => sum + cell[2], 0), inventory.meta.count);
    assert.ok(cells.length < inventory.meta.count / 5);
    assert.ok(cells.every(([lat, lng, count]) => lat < 0 && lng < 0 && count > 0));
});

test('a cobertura da OD distingue dia, janelas de seis horas e ausência de amostra', () => {
    const covered = [0, 1, 2, 3, 4].map(period => zones.filter(z => observation(z, period)));
    assert.deepEqual(covered.map(set => set.length), [330, 2, 308, 314, 197]);
    assert.equal(new Set(covered[0].map(z => z.district)).size, 95);
    const index = indexZones(walking);
    const se = zoneAt(index, -23.5505, -46.6333);
    assert.equal(se.name, 'Sé');
    assert.ok(observation(se).density > 0);
    assert.equal(observation(se, 1), null);
    assert.ok(observation(se, 2).density < observation(se, 3).density);
    assert.equal(observation(zoneAt(index, 0, 0)), null);
    assert.equal(observation({ samples: 9, density: 1e6 }), null);
    assert.equal(activityTone(2000, 1), activityTone(2000, 3));
    assert.ok(activityTone(2000, 1) < activityTone(8000, 1));
    assert.equal(activityTone(0, 0), 0);
});

test('o índice consulta o polígono correto e exclui anéis internos', () => {
    const outer = [[0, 0], [0, 4], [4, 4], [4, 0], [0, 0]];
    const inner = [[1, 1], [1, 2], [2, 2], [2, 1], [1, 1]];
    const zone = { rings: [outer, inner] };
    const index = indexZones({ meta: walking.meta, zones: [zone] });
    assert.equal(zoneAt(index, 3, 2), zone);
    assert.equal(zoneAt(index, 1.5, 1.5), undefined);
});

test('os três gradientes saem do transparente e chegam a núcleos de cores distintas', () => {
    const peaks = {};
    for (const theme of Object.keys(RAMPS)) {
        const pixels = new Uint8ClampedArray(11 * 11 * 4);
        const point = { x: 5, y: 5, radius: 5, tone: 1 };
        paintZones(pixels, 11, 11, [point], theme);
        const color = x => Array.from(pixels.slice(4 * (55 + x), 4 * (56 + x)));
        peaks[theme] = color(5);
        assert.equal(color(0)[3], 0);
        assert.ok(color(1)[3] < color(5)[3]);
        assert.ok(color(5)[3] > 160);
    }
    assert.ok(peaks.heat[0] > peaks.heat[1]);
    assert.ok(peaks.flow[1] > peaks.flow[0]);
    assert.ok(peaks.luz[2] > peaks.luz[1]);
});
