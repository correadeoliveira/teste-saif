import { supportPoints } from './city.js';
import { expandBusGroup, groupSupportPoints } from './supportGroups.js';
import { number, ViewportLayer } from './ViewportLayer.js';

class Stops extends ViewportLayer {
    constructor(map, notify) {
        super(map, notify, 'bus', async () => (await import('../../shared/mobility/bus.json')).default);
    }

    render(bounds) {
        const zoom = this.map.getZoom();
        const stops = this.data.points.filter(([lat, lng]) =>
            lat >= bounds.getSouth() && lat <= bounds.getNorth() &&
            lng >= bounds.getWest() && lng <= bounds.getEast()
        ).map(([lat, lng, id, name]) => ({ lat, lng, id, name, type: 'bus' }));

        // Leave space for the count at city scale. Only mount a marker per group.
        const spacing = Math.max(48, Math.min(80, 48 + (16 - zoom) * 7));
        const groups = groupSupportPoints(stops, stop => this.map.project(stop, zoom), spacing);
        const dense = groups.some(group => expandBusGroup(group.points, zoom, this.map.getMaxZoom()));
        this.notify({
            groups, accessed: this.data.meta.accessed,
            text: number(stops.length) + (stops.length === 1 ? ' parada' : ' paradas'),
            note: !stops.length ? 'Nenhuma parada nesta área.' : dense ?
                'O número indica paradas por grupo.' : 'Toque no ônibus para consultar a parada.',
            action: dense ? 'Aproximar' : null,
            run: () => this.map.setZoom(Math.max(15, zoom + 1), { animate: false }),
        });
    }
}

export class MarkerManager {
    constructor(map, notify) {
        this.notify = notify;
        this.stops = new Stops(map, notify);
        this.sites = supportPoints;
        this.visible = false;
    }

    showSafePoints(visible) {
        if (this.visible === visible) return;
        this.visible = visible;
        this.notify('safe', visible ? this.sites : null);
    }

    showTransport(visible) {
        if (visible) void this.stops.show();
        else this.stops.hide();
    }

    updateCustomSafePoints(blocked, custom) {
        this.sites = [...supportPoints, ...custom].filter(point => !blocked.has(point.name));
        if (this.visible) this.notify('safe', this.sites);
    }
}
