import { insideRing } from './points.js';
import { shade, smooth, texture } from './heatZones.js';

// Product display rule, not a confidence interval supplied by Metrô.
export const MIN_TRIPS = 10;
export const WINDOWS = ['Dia útil', '00–06h', '06–12h', '12–18h', '18–24h'];

export function observation(zone, windowIndex = 0) {
    const reading = windowIndex === 0 ? zone : zone?.periods[windowIndex - 1];
    return reading?.samples >= MIN_TRIPS ? reading : null;
}

// Both the map and the walking router consume the same published sources.
// An unlabelled or vehicle-count dataset must never act as pedestrian traffic.
export function pedestrianSites(data) {
    if (data?.meta?.kind !== 'pedestrian_crossings' || !Array.isArray(data.sites)) {
        throw new Error('Esperadas contagens de pedestres.');
    }
    return data.sites;
}

// Keep the per-zone geometry and its envelope together for inexpensive
// viewport and route queries. Multipolygons and interior rings use even-odd.
export function indexZones(data) {
    if (data?.meta?.kind !== 'walking_trip_ends' || !Array.isArray(data.zones)) {
        throw new Error('Esperadas viagens exclusivamente a pé.');
    }
    return data.zones.map(zone => {
        let north = -90, south = 90, east = -180, west = 180;
        for (const ring of zone.rings) {
            for (const [lat, lng] of ring) {
                north = Math.max(north, lat);
                south = Math.min(south, lat);
                west = Math.min(west, lng);
                east = Math.max(east, lng);
            }
        }
        return { zone, north, south, east, west };
    });
}

export function zoneAt(index, lat, lng) {
    return index.find(item => item.north >= lat && item.south <= lat && item.east >= lng &&
        item.west <= lng && item.zone.rings.reduce((inside, ring) =>
            inside !== insideRing(lat, lng, ring), false))?.zone;
}

// Fixed scale per unit: one full weekday vs one six-hour period. Never give
// two night observations an entire palette just because other data is missing.
export function activityTone(density, windowIndex) {
    return Math.min(1, Math.sqrt(density / (windowIndex ? 16000 : 32500)));
}

// Smooth on a padded canvas. The mask stays sharp at the municipal boundary
// and at gaps in coverage. Do not create point measurements at zone centres.
export function paintWalkingZones({ map, ratio, width, height, ctx, pxPerM, project }, index, period) {
    const resolution = Math.max(ratio, pxPerM * 10);
    const radius = Math.max(1, Math.round(pxPerM * 160 / resolution));
    const border = radius + 1;
    const layer = document.createElement('canvas');
    const w = layer.width = Math.ceil(width / resolution) + border * 2;
    const h = layer.height = Math.ceil(height / resolution) + border * 2;
    const pen = layer.getContext('2d');
    const sparse = index.filter(item => observation(item.zone, period)).length < 10;
    const outlines = new Path2D();
    const visible = map.getBounds().pad(border * resolution / Math.min(width, height));
    for (const { zone, north, south, east, west } of index) {
        if (north < visible.getSouth() || south > visible.getNorth() ||
            east < visible.getWest() || west > visible.getEast()) continue;
        const mark = observation(zone, period);
        if (!mark) continue;
        const tone = activityTone(mark.density, period);
        pen.fillStyle = 'rgb(' + Math.round(tone * 255) + ',0,0)';
        pen.beginPath();
        for (const ring of zone.rings) {
            for (const [i, point] of ring.entries()) {
                const p = project(...point);
                const x = p.x / resolution + border, y = p.y / resolution + border;
                if (i === 0) pen.moveTo(x, y);
                else pen.lineTo(x, y);
                if (sparse) {
                    if (i === 0) outlines.moveTo(p.x, p.y);
                    else outlines.lineTo(p.x, p.y);
                }
            }
            pen.closePath();
        }
        pen.fill('evenodd');
    }
    const frame = pen.getImageData(0, 0, w, h);
    const pixels = frame.data;
    const colors = texture('flow');
    // Integral image avoids a blur filter (unavailable on older iOS WebKit).
    const sum = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) {
        let row = 0;
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            row += Math.round(pixels[i * 4] * (pixels[i * 4 + 3] / 255));
            sum[i] = row + (y ? sum[i - w] : 0);
        }
    }
    const area = (radius * 2 + 1) ** 2 * 255;
    for (let y = border; y < h - border; y++) {
        const down = (y + radius) * w, up = (y - border) * w;
        for (let x = border; x < w - border; x++) {
            const i = (y * w + x) * 4;
            if (!pixels[i + 3]) continue;
            const left = x - border, right = x + radius;
            const average = (sum[down + right] - sum[down + left] - sum[up + right] + sum[up + left]) / area;
            const tone = 0.8 * average + 0.2 * pixels[i] / 255;
            shade(pixels, i, colors, tone, 0.08 + 0.64 * smooth(tone));
        }
    }
    pen.putImageData(frame, 0, 0);
    ctx.drawImage(layer, border, border, width / resolution, height / resolution, 0, 0, width, height);
    if (sparse) {
        // Mark the few surveyed boundaries without increasing their intensity.
        ctx.lineWidth = 1.5 * ratio;
        ctx.strokeStyle = '#49ffc1';
        ctx.stroke(outlines);
    }
}
