import L from './leafletSetup.js';
import { crimeZoneMix, paintZones, shade, smooth, texture, zoneTone, ZONE_RADIUS_M } from './heatZones.js';

// One transparent surface below markers and walking routes. On pan Leaflet
// moves the existing bitmap. Only repaint when the gesture has finished.
export const HeatCanvas = L.Layer.extend({
    initialize(theme, paint) {
        this.theme = theme;
        this.paint = paint;
    },
    getEvents() {
        return { moveend: this.draw, resize: this.draw };
    },
    onAdd(map) {
        this.canvas = L.DomUtil.create('canvas', 'leaflet-heatmap-layer leaflet-zoom-hide', map.getPane('overlayPane'));
        this.canvas.dataset.heat = this.theme;
        this.canvas.parentElement.prepend(this.canvas);
        this.draw();
    },
    onRemove() {
        this.canvas.remove();
        this.canvas = null;
    },
    draw() {
        if (!this.canvas) return;
        const map = this._map;
        const size = map.getSize();
        const origin = map.containerPointToLayerPoint([0, 0]);
        L.DomUtil.setPosition(this.canvas, origin);
        if (!size.x || !size.y) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const width = this.canvas.width = Math.round(size.x * ratio);
        const height = this.canvas.height = Math.round(size.y * ratio);
        this.canvas.style.width = size.x + 'px';
        this.canvas.style.height = size.y + 'px';
        const screen = map.getPixelOrigin().add(origin);
        const zoom = map.getZoom();
        const project = (lat, lng) => map.project([lat, lng]).subtract(screen).multiplyBy(ratio);
        const pxPerM = ratio * map.options.crs.scale(zoom) / 40075016.69;
        const ctx = this.canvas.getContext('2d');
        const spots = (samples, meters, minPx = 1.25) => {
            const padded = map.getBounds().pad((pxPerM * meters * 1.2 / ratio + minPx) / Math.min(size.x, size.y));
            const visible = [];
            for (const [lat, lng, tone] of samples) {
                if (tone <= 0 || !padded.contains([lat, lng])) continue;
                const p = project(lat, lng);
                const radius = Math.max(minPx * ratio, pxPerM * meters / Math.cos(lat * Math.PI / 180));
                visible.push({ x: p.x, y: p.y, radius, tone });
            }
            if (!visible.length) return;
            const frame = ctx.createImageData(width, height);
            paintZones(frame.data, width, height, visible, this.theme);
            ctx.putImageData(frame, 0, 0);
        };
        this.paint({ map, zoom, ctx, width, height, size, ratio, pxPerM, project, spots });
    },
});

export const HeatLayer = HeatCanvas.extend({
    initialize() {
        HeatCanvas.prototype.initialize.call(this, 'heat', this.paintCrime);
    },
    setField(field, cuts) {
        this.field = field;
        this.cuts = cuts;
        this.draw();
    },
    setData(points, scale) {
        this.field = null;
        this.samples = scale ? points.map(([lat, lng, w]) => [lat, lng, zoneTone(w, scale.cuts)]) : [];
        this.draw();
    },
    paintCrime({ zoom, ctx, size, width, height, spots, map }) {
        if (!this.samples?.length) return;
        // Filtered slices have no matching grid. Never mix in the general KDE.
        const detail = this.field ? crimeZoneMix(zoom) : 1;
        if (detail > 0) spots(this.samples, ZONE_RADIUS_M);
        if (detail === 1) return;

        const backing = document.createElement('canvas');
        const step = Math.min(4, Math.max(1, 2 ** (zoom - 11)));
        const w = backing.width = Math.ceil(size.x / step);
        const h = backing.height = Math.ceil(size.y / step);
        const buffer = backing.getContext('2d');
        const pixels = buffer.createImageData(w, h);
        const colors = texture('heat');
        const lngs = Array.from({ length: w }, (_, i) =>
            map.containerPointToLatLng([(i + 0.5) * size.x / w, 0]).lng);
        for (let y = 0; y < h; y++) {
            const lat = map.containerPointToLatLng([0, (y + 0.5) * size.y / h]).lat;
            for (let x = 0; x < w; x++) {
                const weight = this.field(lat, lngs[x]);
                if (!weight) continue;
                const tone = zoneTone(weight, this.cuts);
                shade(pixels.data, (y * w + x) * 4, colors, tone, smooth(tone / 0.49));
            }
        }
        buffer.putImageData(pixels, 0, 0);
        // Crossfade premultiplied pixels on the same canvas so overlapping
        // samples and grid cells never double the opacity of the heatmap.
        ctx.save();
        if (detail > 0) {
            ctx.globalCompositeOperation = 'destination-in';
            ctx.globalAlpha = detail;
            ctx.fillRect(0, 0, width, height);
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 1 - detail;
        }
        ctx.drawImage(backing, 0, 0, width, height);
        ctx.restore();
    },
});
