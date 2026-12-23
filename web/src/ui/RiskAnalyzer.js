import { nearestSample } from '../../../shared/web/heatmap-loader.js';
import { safePoints, publicTransport } from '../data/MockData.js';

const labels = {
    unknown: 'SEM DADOS', low: 'BAIXO', medium: 'MÉDIO', high: 'ALTO', critical: 'CRÍTICO',
};

export class RiskAnalyzer {
    constructor(crimeMap) {
        this.crimeMap = crimeMap;
        this._currentLevel = 'unknown';
    }

    analyze(lat, lng) {
        const { samples, cuts, _heatmapResult: result } = this.crimeMap;
        const map = this.crimeMap.getMap();
        const sample = nearestSample(samples, [lat, lng], map);
        const level = !sample || !cuts ? 'unknown'
            : sample.weight >= cuts.p97 ? 'critical'
            : sample.weight >= cuts.p90 ? 'high'
            : sample.weight >= cuts.p70 ? 'medium' : 'low';
        this._currentLevel = level;
        this.crimeMap.updateThreatBadge(level);
        const badge = document.getElementById('risk-level-badge');
        badge.className = 'risk-level-value ' + level;
        badge.textContent = labels[level];
        const origin = result?.source === 'real' ? 'SSP-SP' : 'SIMULAÇÃO';
        const tag = document.createElement('span');
        tag.className = 'risk-tag';
        tag.textContent = !result ? 'Carregando…' : sample
            ? `${origin} · ${Math.round(sample.distance)} m` : `${origin} · sem amostra`;
        document.getElementById('risk-group-tags').replaceChildren(tag);
        document.getElementById('risk-narrative').textContent = !result ? 'Carregando a camada de calor…'
            : !sample ? 'Sem amostra da fatia em até 500 m do centro do mapa.'
            : `Peso relativo ${sample.weight.toFixed(2).replace('.', ',')} na fatia exibida. A intensidade histórica não estima o risco individual.`;
        const nearby = (points) => points.filter((p) => map.distance([lat, lng], [p.lat, p.lng]) <= 500).length;
        document.getElementById('nearby-safepoints').textContent = `${nearby(safePoints)} em 500 m`;
        document.getElementById('nearby-transport').textContent = `${nearby(publicTransport)} em 500 m`;
    }

    getCurrentLevel() { return this._currentLevel; }
}
