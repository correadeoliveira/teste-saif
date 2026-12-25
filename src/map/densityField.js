// The published grid starts in the southwest. Values describe cell centres,
// not vertices. Do not extrapolate into a masked cell or outside the city.
export function densityField(grid, general) {
    const { meta, width, height, bbox, values, nearest_m: nearest, scale } = grid ?? {};
    const n = width * height;
    if (meta?.weight !== 'relative_kde' || meta.municipality_ibge !== '3550308' ||
        meta.crime_type !== 'all' || meta.period !== 'all' || meta.local_radius_m !== 500 ||
        !general?.meta || !meta.source_sha256 || meta.normalization !== 'training_peak' ||
        meta.name !== 'kde' || meta.order !== 'south_to_north_west_to_east' ||
        ['source_sha256', 'version', 'incident_count', 'normalization', 'name', 'bandwidth_m',
            'municipality_ibge', 'crime_type', 'period', 'weight'].some(key => meta[key] !== general.meta[key]) ||
        !Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2 ||
        !Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite) ||
        !(bbox[0] < bbox[2] && bbox[1] < bbox[3]) || !Number.isSafeInteger(scale) || scale <= 0 ||
        !Array.isArray(values) || values.length !== n || !Array.isArray(nearest) || nearest.length !== n ||
        !values.every((v, i) => Number.isSafeInteger(v) && v >= -2 && v <= scale &&
            Number.isSafeInteger(nearest[i]) && (v === -2 ? nearest[i] === -2 : nearest[i] >= 0))) {
        throw new Error('Grade de incidência incompatível com a publicação do mapa.');
    }
    const [west, south, east, north] = bbox;
    const dx = width / (east - west);
    const dy = height / (north - south);
    const usable = i => values[i] >= 0 && nearest[i] <= meta.local_radius_m;

    return (lat, lng) => {
        if (!(south <= lat && lat <= north && west <= lng && lng <= east)) return null;
        const x = (lng - west) * dx;
        const y = (lat - south) * dy;
        if (!usable(Math.min(height - 1, Math.floor(y)) * width + Math.min(width - 1, Math.floor(x)))) {
            return null;
        }
        const left = Math.floor(x - 0.5);
        const lower = Math.floor(y - 0.5);
        let weighted = 0;
        let total = 0;
        for (let row = lower; row <= lower + 1; row++) {
            if (row < 0 || row >= height) continue;
            for (let col = left; col <= left + 1; col++) {
                const i = row * width + col;
                if (col < 0 || col >= width || !usable(i)) continue;
                const weight = (1 - Math.abs(x - col - 0.5)) * (1 - Math.abs(y - row - 0.5));
                weighted += values[i] * weight;
                total += weight;
            }
        }
        return total ? weighted / (total * scale) : null;
    };
}
