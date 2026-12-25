import { lightingOverview, queryLighting } from '../../shared/web/lighting.js';
import { HeatCanvas } from './HeatLayer.js';
import { date, number, showReading, ViewportLayer } from './ViewportLayer.js';

function box(bounds) {
    return { south: bounds.getSouth(), west: bounds.getWest(), north: bounds.getNorth(), east: bounds.getEast() };
}

export class LightingLayer extends ViewportLayer {
    constructor(map, notify) {
        super(map, notify, 'luz', async () => (await import('../../shared/mobility/lighting.json')).default);
        this.surface = new HeatCanvas('luz', frame => this.paint(frame));
    }

    paint({ map, zoom, spots }) {
        if (zoom <= 12) {
            this.overview ??= lightingOverview(this.data).map(([lat, lng, n]) => [lat, lng, n / 175]);
            spots(this.overview, 330);
            return;
        }
        // Include lamps outside the frame that contribute to its edge.
        const radius = zoom === 13 ? 88 : zoom === 14 ? 56 : 35;
        const bounds = map.getBounds();
        const pad = radius / Math.min(bounds.getNorth() - bounds.getSouth(),
            bounds.getEast() - bounds.getWest()) / 100000;
        const samples = [];
        const weight = 0.28 * (35 / radius) ** 2;
        queryLighting(this.data, box(bounds.pad(pad)), 0, (lat, lng) => samples.push([lat, lng, weight]));
        spots(samples, radius);
    }

    render(bounds) {
        this.surface.addTo(this.layer);
        const { total } = queryLighting(this.data, box(bounds), 0);
        this.notify({
            text: number(total) + ' locais · ILUME ' + date(this.data.meta.date),
            note: 'Densidade de postes cadastrados. Sem verificação de funcionamento.',
            action: this.map.getZoom() < 16 && total ? 'Aproximar' : null,
            run: () => this.map.setZoom(16, { animate: false }),
        });
    }

    inspect(at) {
        if (!this.data) return;
        const { points } = queryLighting(this.data, box(at.toBounds(200)));
        const nearby = points.map(p => ({ type: p[2], meters: this.map.distance(at, p) }))
            .filter(p => p.meters <= 100).sort((a, b) => a.meters - b.meters);
        const nearest = nearby[0];
        showReading(this.map, this.layer, at, 'Iluminação · até 100 m', [
            nearest ? number(nearby.length) + ' locais cadastrados' : 'Sem cadastro próximo.',
            nearest && nearest.type + ' a ' + Math.round(nearest.meters) + ' m',
            'ILUME · ' + date(this.data.meta.date) + ' · funcionamento desconhecido.',
        ]);
    }
}
