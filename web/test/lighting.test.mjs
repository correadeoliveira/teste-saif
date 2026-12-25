import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { queryLighting } from '../../shared/web/lighting.js';

const file = new URL('../../shared/mobility/lighting.json', import.meta.url);
const inventory = JSON.parse(readFileSync(file, 'utf8'));
const box = (lat, lng, d = 0.002) => ({ south: lat - d, west: lng - d, north: lat + d, east: lng + d });

test('GeoSampa lighting release is attributed, complete and compact', () => {
    const { meta, cells, types } = inventory;
    assert.match(meta.source, /Prefeitura de São Paulo .*GeoSampa .*SMUL\/ILUME/);
    assert.match(meta.source_url, /^https:\/\/wfs\.geosampa\.prefeitura\.sp\.gov\.br\/.*:iluminacao_publica$/);
    assert.equal(meta.license, 'CC BY-SA 4.0');
    assert.equal(meta.license_url, 'https://creativecommons.org/licenses/by-sa/4.0/');
    assert.match(meta.source_sha256, /^[a-f0-9]{64}$/);
    assert.ok(Date.parse(meta.date) <= Date.parse(meta.accessed));
    assert.ok(meta.source_count >= meta.count && meta.count > 500000);
    assert.ok(types.length > 0 && types.length <= 16 && types.every(type => type.trim()));
    let total = 0;
    const bounds = { south: 90, west: 180, north: -90, east: -180 };
    for (const [key, payload] of Object.entries(cells)) {
        const [y, x] = key.split(',').map(Number);
        const bytes = Buffer.from(payload, 'base64');
        assert.equal(bytes.toString('base64'), payload);
        assert.equal(bytes.length % 3, 0);
        let previous = -1;
        for (let i = 0; i < bytes.length; i += 3) {
            const value = bytes.readUIntBE(i, 3);
            const offset = value & 0xfffff;
            const dy = offset >> 10;
            const dx = offset & 1023;
            assert.ok(dy < 1000 && dx < 1000 && (value >> 20) < types.length);
            assert.ok(offset > previous, 'each displayed position must be unique and sorted');
            previous = offset;
            const lat = (y * 1000 + dy) / 100000;
            const lng = (x * 1000 + dx) / 100000;
            bounds.south = Math.min(bounds.south, lat);
            bounds.west = Math.min(bounds.west, lng);
            bounds.north = Math.max(bounds.north, lat);
            bounds.east = Math.max(bounds.east, lng);
            total++;
        }
    }
    assert.deepEqual(meta.bounds, bounds);
    assert.equal(total, meta.count);
    assert.deepEqual(queryLighting(inventory, bounds), { points: [], total, truncated: true });
});

test('real inventory covers central, eastern, northwestern and southern São Paulo', () => {
    for (const area of [box(-23.5505, -46.6333), box(-23.5505, -46.45),
        box(-23.413, -46.753), box(-23.829, -46.727)]) {
        const { points, total, truncated } = queryLighting(inventory, area);
        assert.ok(total > 0 && total === points.length && !truncated);
        for (const [lat, lng, kind] of points) {
            assert.ok(lat >= area.south && lat <= area.north);
            assert.ok(lng >= area.west && lng <= area.east);
            assert.ok(inventory.types.includes(kind));
        }
        assert.deepEqual(queryLighting(inventory, area, total - 1), { points: [], total, truncated: true });
        assert.deepEqual(queryLighting(inventory, area, total).points, points);
    }
    assert.deepEqual(queryLighting(inventory, box(0, 0)), { points: [], total: 0, truncated: false });
});

test('inclusive cell edges, technology and sub-metre clipping survive decoding', () => {
    const data = {
        meta: { bounds: box(-23.56, -46.64, 0.1) },
        types: ['A', 'B'],
        cells: {
            '-2357,-4665': Buffer.from([0x0f, 0x9f, 0xe7]).toString('base64'), // 999, 999
            '-2356,-4664': Buffer.from([0x10, 0, 0]).toString('base64'), // 0, 0
        },
    };
    assert.deepEqual(queryLighting(data, box(-23.56, -46.64, 0.00002)).points,
        [[-23.56001, -46.64001, 'A'], [-23.56, -46.64, 'B']]);
    assert.deepEqual(queryLighting(data, box(-23.56, -46.64, 0)).points, [[-23.56, -46.64, 'B']]);
    assert.equal(queryLighting(data, box(-23.56, -46.64, 0.000009)).total, 1);
    assert.throws(() => queryLighting(data, box(NaN, 0)), RangeError);
    assert.throws(() => queryLighting(data, box(0, 0), -1), RangeError);
});
