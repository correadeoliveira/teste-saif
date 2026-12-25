import { markerText } from './points.js';
import { loadSelection, nearestSample } from '../../shared/web/heatmap-loader.js';
import { logHeatmap } from '../../shared/web/telemetry.js';
import L from './leafletSetup.js';
import { densityField } from './densityField.js';
import { HeatLayer } from './HeatLayer.js';
import { SP_CENTER, CITY_BOUNDS, districtAt, neighborhoods } from './city.js';
import { heatmapLoader } from '../data/HeatmapLoader.js';
import { RouteManager } from './RouteManager.js';
import { MarkerManager } from './MarkerManager.js';
import { FlowLayer } from './FlowLayer.js';
import { LightingLayer } from './LightingLayer.js';
import { createLocalBasemap } from './LocalBasemap.js';
import { computeRiskScale } from './riskScale.js';

const INSPECTION_RADIUS_M = 500;
const weightFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 5 });

export class CrimeMap {
    constructor(notify) {
        this.notify = notify;
        this._heatmapLoader = heatmapLoader;
        this._currentDatasetKey = null;
    }

    init() {
        this.map = L.map('map', {
            center: SP_CENTER,
            zoom: document.getElementById('map').clientWidth >= 640 ? 12 : 11,
            zoomControl: false,
            fadeAnimation: false,
            attributionControl: false,
            maxZoom: 18,
            minZoom: 9,
            preferCanvas: true
        });

        createLocalBasemap(L).addTo(this.map);

        this.heatLayer = new HeatLayer().addTo(this.map);
        this._loadSeq = 0;
        this.markerManager = new MarkerManager(this.map, this.notify);
        this.routeManager = new RouteManager(this.map, this.notify);
        this.flowLayer = new FlowLayer(this.map, this.notify);
        this.lightingLayer = new LightingLayer(this.map, this.notify);
        this.setupEvents();
    }

    showCity() {
        this.map.fire('navigate');
        this.map.fitBounds(CITY_BOUNDS, {
            paddingTopLeft: [14, 95], paddingBottomRight: [14, 118], animate: false,
        });
    }

    showDistrict(name) {
        const district = neighborhoods.find(d => d.name === name);
        if (!district) return this.showCity();
        this.map.fire('navigate');
        // Leave room for nearby services between the toolbar and the support legend.
        const compactSupport = this.markerManager.visible && this.map.getSize().y < 390;
        this.map.setView(district.center, compactSupport ? 13 : 14, { animate: false });
    }

    showPosition(fix) {
        this.positionLayer?.remove();
        this.positionLayer = null;
        if (!fix) return;
        const center = [fix.lat, fix.lng];
        const layer = L.layerGroup().addTo(this.map);
        this.positionLayer = layer;
        if (fix.accuracy > 0) {
            L.circle(center, { radius: fix.accuracy, color: '#00ff9f', weight: 1,
                fillOpacity: 0.10, interactive: false }).addTo(layer);
        }
        L.marker(center, {
            title: 'Sua posição', zIndexOffset: 1000, interactive: false,
            icon: L.divIcon({ className: 'saifen-position', iconSize: [18, 18] }),
        }).addTo(layer);
        if (fix.center) {
            this.map.fire('navigate');
            this.map.setView(center, Math.max(15, this.map.getZoom()), { animate: false });
        }
    }

    getMap() { return this.map; }

    destroy() {
        this._loadSeq++;
        this.routeManager.hide();
        this.lightingLayer.hide();
        this.flowLayer.hide();
        this.markerManager.showTransport(false);
        // Leaflet ainda pode disparar o moveend adiado de um resize após remove().
        this.map?.off('moveend', this._publishPosition);
        this.map?.remove();
        this.map = null;
    }

    async loadRealHeatmap(types = 'all', periods = 'all') {
        const datasetKey = JSON.stringify([types, periods]);
        const seq = ++this._loadSeq;
        if (datasetKey === this._currentDatasetKey) return this._heatmapResult;
        const started = performance.now();
        try {
            const slice = await loadSelection(this._heatmapLoader, types, periods);
            const { points, count, crimeType, period, fallback, composite } = slice;
            if (seq !== this._loadSeq) return { count, source: 'stale' };

            const scale = computeRiskScale(points);
            this._setHeatmapData(points, scale);
            // Only the general layer has a companion surface. Never mix
            // individual filters or mismatched releases with the general grid.
            if (scale && crimeType === 'all' && period === 'all' && slice.meta?.source_sha256) {
                const target = this._heatmapData;
                void this._heatmapLoader.loadGrid().then(grid => {
                    if (this.map && target === this._heatmapData) {
                        const field = densityField(grid, slice);
                        this.heatLayer.setField(field, scale.cuts);
                        target.field = field;
                        this._refreshInspection();
                    }
                }).catch(() => { /* Keep the validated point layer available. */ });
            }

            this._currentDatasetKey = fallback ? null : datasetKey;

            // Aquece as demais fatias uma vez, ocioso, para a troca de filtro
            // na aba STATS não virar um fetch na frente do usuário.
            if (!this._prefetchStarted) {
                this._prefetchStarted = true;
                this._heatmapLoader.prefetch();
            }

            this._heatmapResult = { count, crimeType, period, fallback, composite, source: 'real', scale };
            this._refreshInspection();
            logHeatmap('static', count, performance.now() - started, fallback);
            document.dispatchEvent(new CustomEvent('heatmap:loaded', { detail: this._heatmapResult }));
            return this._heatmapResult;
        } catch {
            if (seq !== this._loadSeq) return { count: 0, source: 'stale' };
            this._setHeatmapData([], null);
            this._currentDatasetKey = null;
            const detail = { count: 0, crimeType: 'all', period: 'all', source: 'unavailable' };
            this._heatmapResult = detail;
            this._refreshInspection();
            logHeatmap('unavailable', detail.count, performance.now() - started, true);
            document.dispatchEvent(new CustomEvent('heatmap:loaded', { detail }));
            return detail;
        }
    }

    _setHeatmapData(points, scale) {
        this._heatmapData = { points };
        this.heatLayer.setData(points, scale);
    }

    _refreshInspection() {
        if (this._inspectionPopup?.isOpen()) this._inspectPoint(this._inspectionPopup.getLatLng());
    }

    _inspectPoint(latlng) {
        const content = document.createElement('div');
        const title = document.createElement('div');
        const detail = document.createElement('div');
        title.className = 'popup-title';
        detail.className = 'popup-desc';
        const result = this._heatmapResult;
        title.textContent = result?.source === 'real' ? 'Fatia SSP-SP' :
            'Camada de calor indisponível';

        const sample = nearestSample(this._heatmapData?.points, latlng, this.map, INSPECTION_RADIUS_M);
        const slice = result && [result.crimeType, result.period]
            .filter((value) => value !== 'all').join(' · ');
        if (slice) title.textContent += ` · ${slice}`;
        if (result?.composite) title.textContent += ' · máximo das fatias';
        if (result?.fallback) title.textContent += ' · filtro indisponível';
        detail.textContent = !result ? 'Carregando a fatia de calor.' : !sample
            ? `Sem amostra da fatia em até ${INSPECTION_RADIUS_M} m.`
            : `Peso relativo ${weightFormat.format(sample.weight)} · amostra a ${Math.round(sample.distance)} m`;
        content.append(title, detail);
        const weight = this._heatmapData?.field?.(latlng.lat, latlng.lng);
        if (weight != null) {
            const line = document.createElement('div');
            line.className = 'popup-desc';
            line.textContent = 'Grade das rotas · peso ' + weightFormat.format(weight);
            content.append(line);
        }
        this._inspectionPopup ??= L.popup({ maxWidth: 224, autoPanPaddingTopLeft: [12, 72],
            autoPanPaddingBottomRight: [12, 128] });
        this._inspectionPopup.setLatLng(latlng).setContent(content).openOn(this.map);
    }

    applyFilters(filters) {
        void this.loadRealHeatmap(filters.types, filters.periods ?? filters.period);
    }

    showHeatmap(visible) {
        this.map.getContainer().classList.toggle('with-heat', visible);
        if (visible) this.heatLayer.addTo(this.map);
        else {
            this.heatLayer.remove();
            this._inspectionPopup?.remove();
        }
    }

    updateCustomPoints(blockedSafePoints, customSafePoints, customRiskAreas) {
        // Pass to marker manager
        if (this.markerManager) {
            this.markerManager.updateCustomSafePoints(blockedSafePoints, customSafePoints);
        }

        // Handle custom risk areas
        if (!this.customRiskLayer) {
            this.customRiskLayer = L.layerGroup().addTo(this.map);
        }
        this.customRiskLayer.clearLayers();

        customRiskAreas.forEach(area => {
            const circle = L.circle([area.lat, area.lng], {
                color: '#FF0000',
                fillColor: '#FF0000',
                fillOpacity: 0.3,
                radius: 150 // fixed radius for now
            });
            circle.bindPopup(`
                <div class="popup-inner">
                    <div class="popup-type">
                        <span class="dot danger"></span>
                        ÁREA DE RISCO
                    </div>
                    <div class="popup-title">◎ ${markerText(area.name)}</div>
                    <div class="popup-desc">Bloqueio Ativo pelo Usuário</div>
                </div>
            `, { maxWidth: 240 });
            this.customRiskLayer.addLayer(circle);
        });
    }

    setupEvents() {
        this.map.on('click', ({ latlng }) => {
            if (this.routeManager.visible) this.routeManager.select(latlng);
            else if (this.lightingLayer.visible) this.lightingLayer.inspect(latlng);
            else if (this.flowLayer.visible) this.flowLayer.inspect(latlng);
            else if (this.map.hasLayer(this.heatLayer)) this._inspectPoint(latlng);
        });

        this.map.on('mousemove', (e) => {
            const lat = e.latlng.lat.toFixed(4);
            const lng = e.latlng.lng.toFixed(4);
            const latEl = document.getElementById('lat-display');
            const lngEl = document.getElementById('lng-display');
            const coordEl = document.getElementById('coords-display');
            if (latEl) latEl.textContent = lat;
            if (lngEl) lngEl.textContent = lng;
            if (coordEl) coordEl.textContent = `${lat} | ${lng}`;
        });

        this.map.on('zoomend', () => {
            const zoomEl = document.getElementById('zoom-display');
            if (zoomEl) zoomEl.textContent = `Z:${this.map.getZoom()}`;
        });

        const publishPosition = () => {
            const center = this.map.getCenter();
            const region = this.map.getZoom() <= 11 ? 'São Paulo' : districtAt(center.lat, center.lng) || 'Fora do recorte';
            document.dispatchEvent(new CustomEvent('map:moved', {
                detail: { lat: center.lat, lng: center.lng, bounds: this.map.getBounds(), region }
            }));
        };
        this._publishPosition = publishPosition;
        this.map.on('moveend', publishPosition);
        publishPosition();
    }
}
