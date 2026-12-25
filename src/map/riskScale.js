import { riskCuts } from '../../shared/web/risk.js';
import { RAMPS } from './heatZones.js';

/** @type {Array<[string, string, string, number]>} */
const bands = [
    ['baixo', 'BAIXO', RAMPS.heat[0], 0.70],
    ['medio', 'MÉDIO', RAMPS.heat[1], 0.20],
    ['alto', 'ALTO', RAMPS.heat[2], 0.07],
    ['critico', 'CRÍTICO', RAMPS.heat[3], 0.03],
];

// Mesmos cortes do monitor de zona. O zoom não recalcula a distribuição.
export function computeRiskScale(points) {
    const cuts = riskCuts(points);
    if (!cuts) return null;
    const limits = [cuts.min, cuts.p70, cuts.p90, cuts.p97, 1];
    return {
        cuts,
        bands: bands.map(([id, label, color, share], i) => ({
            id, label, color, share, from: limits[i], to: limits[i + 1],
        })),
        stats: { count: points.length, p50: cuts.p50 },
    };
}

export function riskBand(weight, cuts) {
    return weight >= cuts.p97 ? 3 : weight >= cuts.p90 ? 2 : weight >= cuts.p70 ? 1 : 0;
}
