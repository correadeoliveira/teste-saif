import { supportPoints } from './city.js';
import { addPoint, date, number, ViewportLayer } from './ViewportLayer.js';

class Stops extends ViewportLayer {
    constructor(map, notify) {
        super(map, notify, 'bus', async () => (await import('../../shared/mobility/bus.json')).default);
    }

    render(bounds) {
        this.layer.clearLayers();
        const points = this.data.points.filter(([lat, lng]) =>
            lat >= bounds.getSouth() && lat <= bounds.getNorth() &&
            lng >= bounds.getWest() && lng <= bounds.getEast());
        const truncated = points.length > 400;
        this.status(number(points.length) + ' paradas · GeoSampa ' + date(this.data.meta.accessed), truncated, 15);
        if (truncated) return;
        for (const [lat, lng, id, name] of points) {
            addPoint(this.map, this.layer, [lat, lng], '#63caff', 6, 'Parada ' + id, [name, 'Ônibus · GeoSampa']);
        }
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
