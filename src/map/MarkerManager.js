import L from './leafletSetup.js';
import { supportPoints, supportDate } from './city.js';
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
        this.map = map;
        this.notify = notify;
        this.stops = new Stops(map, notify);
        this.sites = L.layerGroup();
        this.updateCustomSafePoints(new Set(), []);
    }

    showSafePoints(visible) {
        if (this.map.hasLayer(this.sites) === visible) return;
        if (visible) this.sites.addTo(this.map);
        else {
            this.sites.popup?.remove();
            this.sites.remove();
        }
        this.notify('safe', visible ? { text: 'Polícia Civil e urgência · horários não verificados' } : null);
    }

    showTransport(visible) {
        if (visible) void this.stops.show();
        else this.stops.hide();
    }

    updateCustomSafePoints(blocked, custom) {
        this.sites.clearLayers();
        for (const point of [...supportPoints, ...custom]) {
            if (blocked.has(point.name)) continue;
            const { lat, lng, type, name, address } = point;
            const pin = addPoint(this.map, this.sites, [lat, lng], type === 'urgencia' ? '#70ffc4' : '#ffcb00',
                7, name, [address, point.id ? 'GeoSampa · ' + date(supportDate) : 'Adicionado nesta sessão']);
            if (!point.id) {
                const label = document.createElement('span');
                label.textContent = name;
                pin.bindTooltip(label, { permanent: true });
            }
        }
    }
}
