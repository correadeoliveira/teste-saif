import L from './leafletSetup.js';
import { HeatCanvas } from './HeatLayer.js';
import { date, number, showReading, ViewportLayer } from './ViewportLayer.js';
import { indexZones, observation, paintWalkingZones, pedestrianSites, WINDOWS, zoneAt } from './walkingZones.js';

async function loadFlow() {
    const [od, stations, counts] = await Promise.all([
        import('../../shared/mobility/walk_od.json'),
        import('../../shared/mobility/station_flow.json'),
        import('../../shared/mobility/counts_sp.json'),
    ]);
    return {
        zones: indexZones(od.default),
        stations: stations.default.stations,
        bridges: pedestrianSites(counts.default),
    };
}

const shifts = ['07–10h', '17–20h'];
const position = site => [site.lat, site.lng];
const month = stamp => stamp.split('-').reverse().join('/');

export class FlowLayer extends ViewportLayer {
    constructor(map, notify) {
        super(map, notify, 'flow', loadFlow);
        this.surface = new HeatCanvas('flow', frame => this.paint(frame));
        this.mode = 'zones';
        this.period = 0;
    }

    hide() {
        super.hide();
        // Station entries are an optional passenger view. Reopen on walking data.
        if (this.mode === 'stations') this.mode = 'zones';
    }

    value(site) {
        if (this.mode === 'stations') return site.daily;
        return this.period === 0 ? site.morning : site.evening;
    }

    paint(frame) {
        if (this.mode === 'zones') {
            paintWalkingZones(frame, this.data.zones, this.period);
            return;
        }
        const sites = this.data[this.mode];
        const maximum = Math.max(...sites.map(site => this.value(site)));
        frame.spots(sites.map(site => [...position(site), Math.sqrt(this.value(site) / maximum)]), 170, 7);
    }

    change(mode, period = 0) {
        this.layer.popup?.remove();
        this.mode = mode;
        this.period = period;
        if (mode !== 'zones' && (this.map.getZoom() < 10 ||
            !this.data[mode].some(p => this.map.getBounds().contains(position(p))))) {
            this.showAll();
        }
        this.surface.draw();
        this.refresh();
    }

    showAll() {
        this.map.fitBounds(L.latLngBounds(this.data[this.mode].map(position)), {
            paddingTopLeft: [26, 96], paddingBottomRight: [26, 226], animate: false,
        });
    }

    render(bounds) {
        this.surface.addTo(this.layer);
        const common = {
            mode: this.mode, period: this.period,
            change: (mode, period) => this.change(mode, period),
        };
        if (this.mode === 'zones') {
            const measured = this.data.zones.filter(item => observation(item.zone, this.period));
            const covered = measured.length;
            this.notify({ ...common, periods: WINDOWS,
                text: 'OD 2023/24 · ' + covered + '/' + this.data.zones.length + ' zonas',
                note: covered > 0 && covered < 10 ?
                    'Contorno das zonas com amostra suficiente. Partidas e chegadas por km² em dia útil.' :
                    'Viagens a pé em dia útil · partidas e chegadas por km². Sem cor onde faltam dados.',
                action: covered > 0 && covered < 10 ? 'Ver áreas' : null,
                run: () => this.map.fitBounds(L.latLngBounds(measured.flatMap(({ zone }) => zone.rings.flat())),
                    { paddingTopLeft: [18, 96], paddingBottomRight: [18, 222], animate: false }),
            });
            return;
        }
        const stations = this.mode === 'stations';
        const sites = this.data[this.mode];
        const visible = sites.filter(p => bounds.contains(position(p))).length;
        this.notify({
            ...common, periods: stations ? null : shifts,
            text: stations ? 'Metrô e CPTM · out–nov/2026' : 'Ciclocidade · abr–mai/2026',
            note: stations ? 'Entradas por dia, incluindo transferências. Sem contagem de rua.' :
                'Pedestres contados na travessia durante três horas.',
            sites: sites.map(p => p.name + ' · ' + (stations ? p.operator + ' · ' : '') + number(this.value(p))),
            inspect: index => {
                const site = sites[index];
                if (!site) return;
                this.map.setView(position(site), 16, { animate: false });
                this.describe(site);
            },
            action: visible < sites.length ? 'Ver todos' : null,
            run: () => this.showAll(),
        });
    }

    describe(site) {
        const details = this.mode === 'stations' ? [
            site.operator + ' · ' + month(site.month) + ' · Linha ' + site.lines.join(' / '),
            number(site.daily) + ' entradas/dia em média, incluindo transferências.',
            'Demanda na estação. Sem medição das calçadas.',
        ] : [
            'Pedestres · Ciclocidade · ' + date(site.date),
            '07–10h · ' + number(site.morning) + ' passagens',
            '17–20h · ' + number(site.evening) + ' passagens',
        ];
        showReading(this.map, this.layer, position(site), site.name, details);
    }

    inspect(at) {
        if (!this.data) return;
        if (this.mode === 'zones') {
            const zone = zoneAt(this.data.zones, at.lat, at.lng);
            const mark = observation(zone, this.period);
            showReading(this.map, this.layer, at, zone ? zone.name + ' · zona ' + zone.id : 'Fora da pesquisa',
                mark ? [
                    'A pé · OD 2023/24 · ' + WINDOWS[this.period],
                    number(mark.departures) + ' partidas · ' + number(mark.arrivals) + ' chegadas',
                    number(Math.round(mark.density)) + ' por km² · ' + number(mark.samples) + ' viagens na amostra',
                    'Estimativa por zona em dia útil. Sem contagem nesta rua.',
                ] : [zone ? 'Amostra insuficiente para este período.' : 'Sem estimativa para este local.']);
            return;
        }
        const point = this.map.latLngToContainerPoint(at);
        const nearest = this.data[this.mode].map(site => ({ site,
            px: point.distanceTo(this.map.latLngToContainerPoint(position(site))) }))
            .sort((a, b) => a.px - b.px)[0];
        if (nearest.px <= 22 || at.distanceTo(position(nearest.site)) <= 170) this.describe(nearest.site);
        else showReading(this.map, this.layer, at, 'Sem medição próxima', ['Consulte os locais na lista de fluxo.']);
    }
}
