import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { groupSupportPoints } from '../../src/map/supportGroups.js';

const pixels = ({ lng, lat }) => ({ x: lng, y: lat });
const point = (lng, lat = 0) => Object.freeze({ lng, lat });

test('cadastro vazio e um único local mantêm o contrato do marcador', () => {
    assert.deepEqual(groupSupportPoints([], pixels), []);
    const record = { ...point(-46.63, -23.55), name: 'Apoio desta sessão' };
    assert.deepEqual(groupSupportPoints([record], pixels), [
        { center: { lat: -23.55, lng: -46.63 }, points: [record] },
    ]);
});

test('o limite vale nos dois eixos, inclusive para cantos e posições fracionárias', () => {
    const origin = point(0);
    assert.equal(groupSupportPoints([origin, point(45.9, 45.9)], pixels).length, 1);
    assert.equal(groupSupportPoints([origin, point(46, 9)], pixels).length, 2);
    assert.equal(groupSupportPoints([origin, point(8, -46)], pixels).length, 2);
    assert.equal(groupSupportPoints([origin, point(43, 43)], pixels, 44).length, 1);
    assert.equal(groupSupportPoints([origin, point(44, 43)], pixels, 44).length, 2);
});

test('uma sequência de vizinhos não une locais distantes e cada ponto usa o centro mais próximo', () => {
    const [a, b, c, d] = [0, 40, 50, 90].map(x => point(x));
    const groups = groupSupportPoints([d, a, c, b], pixels);
    assert.deepEqual(groups.map(group => group.points), [[a], [c, b, d]]);
    const shifted = ({ lng, lat }) => ({ x: lng - 19.5, y: lat + 101 });
    assert.deepEqual(groupSupportPoints([a, b, c, d], shifted), groups);
});

test('o zoom separa vizinhos e conserva cada serviço no mesmo endereço', () => {
    const a = Object.freeze({ ...point(1), id: 'delegacia', type: 'delegacia' });
    const b = Object.freeze({ ...point(1), id: 'urgencia', type: 'urgencia' });
    const c = point(1.001);
    const active = Object.freeze([c, b, a]);
    assert.equal(groupSupportPoints(active, pixels).length, 1);
    const zoom = ({ lng, lat }) => ({ x: lng * 2 ** 20, y: lat * 2 ** 20 });
    const groups = groupSupportPoints(active, zoom);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].points[0], a);
    assert.equal(groups[0].points[1], b);
    assert.equal(groups[1].points[0], c);
    assert.deepEqual(groupSupportPoints([a, b, c], zoom), groups);
});

test('todos os serviços GeoSampa ficam acessíveis uma única vez, com centros sem sobreposição', () => {
    const file = new URL('../../shared/mobility/support.json', import.meta.url);
    const { points } = JSON.parse(readFileSync(file, 'utf8'));
    for (const zoom of [10, 12.5, 15, 19]) {
        const size = 256 * 2 ** zoom;
        const project = ({ lat, lng }) => ({
            x: size * (lng + 180) / 360,
            y: size * (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2,
        });
        const groups = groupSupportPoints(points, project);
        const remaining = new Set(points);
        const centers = [];
        for (const group of groups) {
            const { lat, lng } = group.points[0];
            assert.deepEqual(group.center, { lat, lng });
            const { x, y } = project(group.center);
            const gap = p => Math.max(Math.abs(p.x - x), Math.abs(p.y - y));
            assert.ok(centers.every(p => gap(p) >= 46));
            centers.push({ x, y });
            for (const member of group.points) {
                assert.ok(remaining.delete(member), 'registro duplicado ou recriado');
                assert.ok(gap(project(member)) < 46, 'serviço longe do marcador');
            }
        }
        assert.equal(remaining.size, 0);
    }
});

test('coordenadas ou espaçamento inválidos falham antes de desenhar o grupo', () => {
    assert.throws(() => groupSupportPoints([point(NaN)], pixels), RangeError);
    assert.throws(() => groupSupportPoints([point(0)], pixels, 0), RangeError);
});
