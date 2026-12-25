// GeoSampa grid, 0.01° cells with coordinates in units of 0.00001°.
// Match the integer floor division in tools/lighting.py even at negative edges.
const cellOf = value => Math.floor(Math.round(value * 100000) / 1000);

/** An over-budget viewport returns its exact count and no biased subset of pins. */
export function queryLighting(data, { south, west, north, east }, limit = 1500, visit) {
    if (![south, west, north, east].every(Number.isFinite) || south > north || west > east
        || !Number.isSafeInteger(limit) || limit < 0) {
        throw new RangeError('Invalid lighting viewport or marker limit');
    }
    const bounds = data.meta.bounds;
    const yMin = cellOf(Math.max(south, bounds.south));
    const yMax = cellOf(Math.min(north, bounds.north));
    const xMin = cellOf(Math.max(west, bounds.west));
    const xMax = cellOf(Math.min(east, bounds.east));
    const points = [];
    let total = 0;
    for (let y = yMin; y <= yMax; y++) {
        for (let x = xMin; x <= xMax; x++) {
            const payload = data.cells[`${y},${x}`];
            if (!payload) continue;
            // Three bytes per position make exactly four base64 characters, no padding.
            if (payload.length % 4) throw new Error('Invalid lighting cell');
            const count = payload.length / 4;
            if (!visit && y > yMin && y < yMax && x > xMin && x < xMax && total + count > limit) {
                total += count;
                continue;
            }
            const bytes = atob(payload);
            for (let i = 0; i < bytes.length; i += 3) {
                const word = (bytes.charCodeAt(i) << 16) | (bytes.charCodeAt(i + 1) << 8)
                    | bytes.charCodeAt(i + 2);
                const lat = (y * 1000 + ((word >> 10) & 1023)) / 100000;
                const lng = (x * 1000 + (word & 1023)) / 100000;
                if (lat < south || lat > north || lng < west || lng > east) continue;
                total++;
                if (visit) visit(lat, lng);
                else if (total <= limit) points.push([lat, lng, data.types[word >> 20]]);
            }
        }
    }
    return { points: total > limit ? [] : points, total, truncated: total > limit };
}

/** Aggregate the whole inventory once. No biased subset or 617k JS objects.
 * Bins stay fixed in world coordinates even as the camera pans. */
export function lightingOverview(data) {
    const bins = new Map();
    queryLighting(data, data.meta.bounds, 0, (lat, lng) => {
        const row = Math.floor(lat * 500), col = Math.floor(lng * 500);
        const key = row * 100000 + col;
        let bin = bins.get(key);
        if (!bin) {
            bin = [(row + 0.5) / 500, (col + 0.5) / 500, 0];
            bins.set(key, bin);
        }
        bin[2]++;
    });
    return Array.from(bins.values());
}
