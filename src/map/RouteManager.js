import L from './leafletSetup.js';
import { departureMinute, planWalk } from './routePlanner.js';
import { routeContext } from './routeExposure.js';
import { heatmapLoader } from '../data/HeatmapLoader.js';

async function loadContext() {
    const [grid, general, lamps, bus, zones, counts] = await Promise.all([
        heatmapLoader.loadGrid(), heatmapLoader.loadPoints(),
        import('../../shared/mobility/lighting.json'), import('../../shared/mobility/bus.json'),
        import('../../shared/mobility/walk_od.json'), import('../../shared/mobility/counts_sp.json'),
    ]);
    return routeContext({ grid, general, lights: lamps.default, survey: counts.default, stops: bus.default, zones: zones.default });
}

export class RouteManager {
    constructor(map, notify) {
        this.map = map;
        this.notify = notify;
        this.layer = L.layerGroup();
        this.renderer = L.svg({ padding: 0.2 });
        this.points = [];
        this.destinationName = null;
        this.onResize = () => this.fitVisibleRoute();
    }

    show(destination) {
        const hasDestination = Number.isFinite(destination?.lat) && Math.abs(destination.lat) <= 90 &&
            Number.isFinite(destination.lng) && Math.abs(destination.lng) <= 180;
        if (this.visible && !hasDestination) return;
        if (!this.visible) {
            this.visible = true;
            this.layer.addTo(this.map);
            this.map.on('resize', this.onResize);
        }
        this.map.closePopup();
        if (hasDestination) {
            this.destinationName = String(destination.name ?? '').trim() || 'Destino';
            this.points = [L.latLng(destination.lat, destination.lng)];
            this.reset(1);
        } else this.render();
    }

    hide() {
        if (!this.visible) return;
        this.map.off('resize', this.onResize);
        this.visible = false;
        this.reset();
        this.layer.remove();
        this.renderer.remove();
        this.notify('routes', null);
    }

    reset(keep = 0) {
        cancelAnimationFrame(this.fitFrame);
        this.controller?.abort();
        this.controller = null;
        this.result = null;
        this.active = 0;
        // Keep points in travel order. When B came from a place, the last
        // selection to undo is A, not B.
        if (!keep) this.destinationName = null;
        this.points = this.destinationName ? this.points.slice(-keep) : this.points.slice(0, keep);
        this.render();
    }

    select({ lat, lng }) {
        if (!this.visible || this.points.length === 2) return;
        const point = L.latLng(lat, lng);
        if (this.points.length && point.distanceTo(this.points[0]) < 15) {
            this.render(this.destinationName ? 'Marque a saída a pelo menos 15 m do destino.' :
                'Marque o destino a pelo menos 15 m da saída.');
            return;
        }
        if (this.destinationName) this.points.unshift(point);
        else this.points.push(point);
        this.render();
    }

    fitVisibleRoute() {
        cancelAnimationFrame(this.fitFrame);
        if (!this.visible || (this.points.length !== 2 && !this.destinationName)) return;
        // React has to lay out the panel before Leaflet can measure the
        // portion of the viewport that remains visible between the controls.
        this.fitFrame = requestAnimationFrame(() => {
            const box = this.map.getContainer().getBoundingClientRect();
            const panel = document.querySelector('.map-sheet')?.getBoundingClientRect();
            const sideBySide = panel && panel.right <= box.left;
            const bottom = panel && !sideBySide ? box.bottom - panel.top + 24 : 42;
            const bounds = L.latLngBounds(this.points);
            for (const walk of this.result?.options ?? []) bounds.extend(L.latLngBounds(walk.path));
            this.map.fitBounds(bounds, {
                paddingTopLeft: [26, sideBySide ? 36 : Math.min(116, box.height * 0.32)],
                paddingBottomRight: [sideBySide ? 90 : 26, Math.min(bottom, box.height * 0.65)],
                maxZoom: this.result ? 18 : this.map.getZoom(), animate: false,
            });
        });
    }

    render(error) {
        this.layer.clearLayers();
        this.map.getContainer().classList.toggle('picking-walk', this.visible && this.points.length < 2);
        if (!this.visible) return;
        const onlyDestination = this.destinationName && this.points.length === 1;
        this.points.forEach((point, i) => L.marker(point, {
            interactive: false, zIndexOffset: 1200,
            icon: L.divIcon({ className: 'walk-point', html: i || onlyDestination ? 'B' : 'A', iconSize: [26, 26] }),
        }).addTo(this.layer));
        if (this.result) {
            const { options } = this.result;
            options.forEach((walk, i) => {
                if (i === this.active) return;
                L.polyline(walk.path, { color: '#ffce65', opacity: 0.88, weight: 4,
                    dashArray: '7 7', interactive: false, className: 'walking-alternative',
                    renderer: this.renderer }).addTo(this.layer);
            });
            L.polyline(options[this.active].path, { color: '#8eeaff', weight: 5, opacity: 1,
                interactive: false, className: 'walking-route', renderer: this.renderer }).addTo(this.layer);
        }
        this.notify('routes', { selected: this.points.length, destination: this.destinationName, busy: !!this.controller,
            result: this.result, active: this.active, error });
    }

    choose(index) {
        if (!this.result?.options[index]) return;
        this.active = index;
        this.render();
    }

    async calculate(time) {
        if (!this.visible || this.points.length !== 2 || this.controller || this.result) return;
        const controller = this.controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 26000);
        this.render();
        try {
            const result = await planWalk({ start: this.points[0], end: this.points[1],
                signal: controller.signal, departure: departureMinute(time), loadContext });
            if (controller !== this.controller) return;
            if (controller.signal.aborted) throw new Error('Tempo esgotado.');
            this.result = result;
            this.active = result.recommended;
            this.controller = null;
            this.render();
        } catch (cause) {
            if (controller !== this.controller) return;
            this.controller = null;
            this.render(controller.signal.aborted ? 'Tempo esgotado. Tente novamente.' :
                cause instanceof TypeError || cause instanceof SyntaxError ? 'Falha na conexão com o serviço de rotas.' : cause.message);
        } finally {
            clearTimeout(timer);
        }
    }
}
