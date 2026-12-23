import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePoint, markerText } from '../../src/map/points.js';

test('parse coordinates strictly, including comma decimals and numeric bounds', () => {
    assert.deepEqual(parsePoint('  Ponto ', '-23,55', '-46.63'), { name: 'Ponto', lat: -23.55, lng: -46.63 });
    assert.deepEqual(parsePoint('Sul', '-90', '180'), { name: 'Sul', lat: -90, lng: 180 });
    for (const latitude of ['', '  ', '90.001', '-91', '3kg', 'Infinity', '.', '1,1.1']) {
        assert.equal(parsePoint('Ponto', latitude, '0'), null);
    }
    assert.equal(parsePoint('Ponto', '0', '181'), null);
    assert.equal(parsePoint('  ', '0', '0'), null);
});

test('Leaflet displays custom names literally', () => {
    assert.equal(markerText('CAFE & <mercado>'), 'CAFE &amp; &lt;mercado&gt;');
});
