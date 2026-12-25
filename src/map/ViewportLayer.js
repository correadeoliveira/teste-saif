import L from './leafletSetup.js';

export const number = value => value.toLocaleString('pt-BR');
export const date = iso => iso.split('-').reverse().join('/');

export function addPoint(map, layer, center, color, radius, title, details) {
    const pin = L.circleMarker(center, {
        radius, color: '#0a0800', weight: 1, fillColor: color, fillOpacity: 0.96,
        bubblingMouseEvents: false,
    }).addTo(layer);
    // Os nomes vêm do cadastro do município ou do usuário. Nunca interprete HTML.
    // O popup é independente do marcador. O pan automático pode renovar
    // a camada visível antes que o usuário consiga ler os detalhes.
    pin.on('click', () => {
        if (map.hasLayer(pin)) showReading(map, layer, center, title, details);
    });
    return pin;
}

export function showReading(map, layer, center, title, details) {
    const body = document.createElement('div');
    for (const text of [title, ...details]) {
        if (!text) continue;
        const line = document.createElement('div');
        line.className = body.childElementCount === 0 ? 'popup-title' : 'popup-desc';
        line.textContent = text;
        body.append(line);
    }
    layer.popup?.remove();
    layer.popup = L.popup({
        maxWidth: 225, autoPanPaddingTopLeft: [12, 95],
        autoPanPaddingBottomRight: [12, window.innerHeight <= 600 ? 112 : 250],
    }).setLatLng(center).setContent(body).openOn(map);
}

export class ViewportLayer {
    constructor(map, notify, id, load) {
        this.map = map;
        this.notify = status => notify(id, status);
        this.load = load;
        this.layer = L.layerGroup();
        this.refresh = () => {
            if (!this.data || !this.visible) return;
            this.render(this.map.getBounds());
        };
    }

    async show() {
        if (this.visible) return;
        this.visible = true;
        this.layer.addTo(this.map);
        this.map.on('moveend', this.refresh);
        const attempt = this.attempt = {};
        try {
            if (!this.data) {
                this.notify({ text: 'Carregando dados…' });
                const data = await this.load();
                if (this.attempt !== attempt) return;
                this.data = data;
            }
            this.refresh();
        } catch {
            if (this.attempt === attempt) this.notify({ text: 'Dados indisponíveis. Reative a camada.' });
        }
    }

    hide() {
        if (!this.visible) return;
        this.visible = false;
        this.attempt = null;
        this.map.off('moveend', this.refresh);
        this.layer.popup?.remove();
        this.layer.clearLayers().remove();
        this.notify(null);
    }

    status(text, truncated, zoom) {
        this.notify({ text, action: truncated ? 'Aproximar' : null,
            run: () => this.map.setZoom(Math.max(zoom, this.map.getZoom() + 1), { animate: false }) });
    }
}
