import L from './leafletSetup.js';

export const number = value => value.toLocaleString('pt-BR');
export const date = iso => iso.split('-').reverse().join('/');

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
}
