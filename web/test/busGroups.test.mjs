import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { expandBusGroup, groupSupportPoints } from '../../src/map/supportGroups.js';

const file = new URL('../../shared/mobility/bus.json', import.meta.url);
const stops = JSON.parse(readFileSync(file, 'utf8')).points.map(([lat, lng, id, name]) =>
    ({ lat, lng, id, name, type: 'bus' }));
const spacing = 48;

test('grupos pequenos e terminais no zoom máximo abrem a lista em vez de aproximar', () => {
    assert.equal(expandBusGroup(stops.slice(0, 8), 15, 18), false);
    assert.equal(expandBusGroup(stops.slice(0, 9), 15, 18), true);
    assert.equal(expandBusGroup(stops.slice(0, 9), 18, 18), false);
    assert.equal(expandBusGroup(Array(10).fill({ type: 'delegacia' }), 12, 18), false);
});

test('paradas na mesma posição mantêm seus códigos e a mesma âncora em qualquer ordem', () => {
    const a = stops[0];
    const b = { ...a, id: a.id + 'B' };
    const project = ({ lat, lng }) => ({ x: lng, y: lat });
    const groups = groupSupportPoints([b, a], project, spacing);
    assert.deepEqual(groups, [{ center: { lat: a.lat, lng: a.lng }, points: [a, b] }]);
    assert.deepEqual(groupSupportPoints([a, b], project, spacing), groups);
});

test('o desempate entre duas paradas não depende da ordem de visita das células', () => {
    const [a, b, c] = [{ lng: 0, lat: 48 }, { lng: 1, lat: 24 }, { lng: 2, lat: 0 }];
    for (const offset of [0, -1.75, 47.5]) {
        const project = ({ lng, lat }) => ({ x: lng + offset, y: lat + offset });
        const groups = groupSupportPoints([c, a, b], project, spacing);
        assert.deepEqual(groups.map(group => group.points), [[a, b], [c]]);
    }
});

test('o zoom separa as paradas GeoSampa sem perder registros nem sobrepor alvos', () => {
    let n = 0;
    for (const zoom of [11, 15, 18]) {
        const size = 256 * 2 ** zoom;
        const project = ({ lat, lng }) => ({
            x: size * (lng + 180) / 360,
            y: size * (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2,
        });
        const groups = groupSupportPoints(stops, project, spacing);
        assert.ok(groups.length > n);
        n = groups.length;
        const remaining = new Set(stops);
        const centers = [];
        for (const { center, points } of groups) {
            assert.equal(center.lat, points[0].lat);
            assert.equal(center.lng, points[0].lng);
            const { x, y } = project(center);
            // As âncoras estão em ordem de longitude. Compare apenas a faixa
            // que ainda pode alcançar o novo alvo.
            for (let i = centers.length - 1; i >= 0 && x - centers[i].x < spacing; i--) {
                assert.ok(Math.abs(y - centers[i].y) >= spacing, 'paradas sobrepostas');
            }
            centers.push({ x, y });
            for (const point of points) {
                assert.ok(remaining.delete(point), 'parada repetida ou recriada');
                const pos = project(point);
                assert.ok(Math.max(Math.abs(x - pos.x), Math.abs(y - pos.y)) < spacing);
            }
        }
        assert.equal(remaining.size, 0);
    }
});
