import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import {
  Activity, ArrowRight, BusFront, ChevronDown, Footprints, Info,
  Lightbulb, MapPin, Maximize, Minus, Plus, Route, ShieldPlus, SlidersHorizontal, X,
} from "lucide-react";
import { neighborhoods } from "../../map/city.js";
import type { CrimeMap } from "../../map/CrimeMap.js";
import type { computeRiskScale } from "../../map/riskScale.js";
import { MapFilterControls, sliceLabel, type MapFilterProps } from "../MapFilters";
import { MapCredits, MapDetails, type Notices } from "./MapDetails";
import { MapLocation, useMapPosition, type useMapZone } from "./MapLocation";
import { RealMap } from "./RealMap";
import { SupportLayer } from "./SupportLayer";
import type { SupportPoint } from "../support";

type Props = Pick<ComponentProps<typeof RealMap>, "activeLayers" | "blockedSafePoints" | "customSafePoints" | "customRiskAreas"> & {
  setActiveLayers: (layers: Set<string>) => void;
  visible: boolean;
  filters: MapFilterProps;
  zone: ReturnType<typeof useMapZone>;
};

const surfaces = [
  { id: "heat", name: "Risco", label: "Risco", icon: Activity },
  { id: "luz", name: "Iluminação", label: "Luz", icon: Lightbulb },
  { id: "flow", name: "Fluxo de pedestres", label: "Pedestres", icon: Footprints },
];
const overlays = [
  { id: "safe", name: "Pontos de apoio", icon: ShieldPlus },
  { id: "bus", name: "Paradas de ônibus", icon: BusFront },
];

type Slice = {
  scale?: ReturnType<typeof computeRiskScale>;
  source: string;
  crimeType: string;
  period: string;
  fallback?: boolean;
  composite?: boolean;
};

function RiskKey({ slice }: { slice: Slice }) {
  const [open, setOpen] = useState(false);
  const { scale, source, crimeType, period, fallback, composite } = slice;
  if (!scale) return <p className="status-line" role="status">
    {source === "loading" ? "Carregando ocorrências…" : "Sem dados para este recorte."}
  </p>;
  const label = sliceLabel(crimeType, period);
  return <div data-risk-legend>
    <button type="button" aria-expanded={open} aria-label={"Risco · " + label} onClick={() => setOpen(!open)}>
      <span>{label === "Todos" ? "Ocorrências" : label}</span>
      <span className="scale-key">Baixa <i style={{ background: "linear-gradient(90deg," +
        scale.bands.map(b => b.color).join(",") + ")" }} /> Alta</span>
      {open ? <ChevronDown size={18} /> : <Info size={17} />}
    </button>
    {(fallback || composite) && <p role="status">{fallback ? "Filtro indisponível · recorte ampliado" : "Máximo das fatias por posição"}</p>}
    {open && <div className="risk-bands">
      <p>Incidência relativa de BOs de celulares. A intensidade indica concentração de registros, sem prever o risco individual.</p>
      {scale.bands.map(b => <div key={b.id}>
        <i style={{ background: b.color }} />{b.label.toLowerCase()}
        <span>{b.from.toFixed(3)} – {b.to.toFixed(3)}</span>
      </div>)}
      <p>SSP-SP · {scale.stats.count.toLocaleString("pt-BR")} amostras · mediana {scale.stats.p50.toFixed(3)}</p>
    </div>}
  </div>;
}

function District({ map }: { map: CrimeMap | null }) {
  const [region, setRegion] = useState("São Paulo");
  useEffect(() => {
    function update(event: Event) {
      setRegion((event as CustomEvent).detail.region);
    }
    document.addEventListener("map:moved", update);
    return () => document.removeEventListener("map:moved", update);
  }, []);
  return <label className="district-picker">
    <MapPin size={20} aria-hidden /><span className="truncate">{region}</span><ChevronDown size={17} aria-hidden />
    <select aria-label="Ir para distrito" value="" onChange={event => map?.showDistrict(event.target.value)}>
      <option value="" disabled>Ir para distrito</option>
      <option value="all">Todo o município</option>
      {neighborhoods.map(({ name }) => <option key={name} value={name}>{name}</option>)}
    </select>
  </label>;
}

export function MapWorkspace({ visible, activeLayers, setActiveLayers, filters, zone, ...points }: Props) {
  const [map, setMap] = useState<CrimeMap | null>(null);
  const [slice, setSlice] = useState<Slice>({ source: "loading", crimeType: "all", period: "all" });
  const [selectedSites, setSelectedSites] = useState<SupportPoint[]>([]);
  const [notices, setNotices] = useState<Notices>({});
  const filterSheet = useRef<HTMLDialogElement>(null);
  const position = useMapPosition();
  const onNotice = useCallback((id: string, value: Notices[keyof Notices]) => {
    setNotices(previous => ({ ...previous, [id]: value }));
  }, []);
  const walking = activeLayers.has("routes");
  const support = !walking && activeLayers.has("safe") ? notices.safe : null;
  const bus = !walking && activeLayers.has("bus") ? notices.bus : null;
  const inspecting = !!(support || bus?.groups) && selectedSites.length > 0;
  const surface = surfaces.find(item => activeLayers.has(item.id));
  const filtered = filters.activeTimes.size < 4 || filters.activeTypes.size < 3;

  useEffect(() => {
    const onLoaded = (event: Event) => setSlice((event as CustomEvent<Slice>).detail);
    document.addEventListener("heatmap:loaded", onLoaded);
    return () => document.removeEventListener("heatmap:loaded", onLoaded);
  }, []);

  // Preserve the route and camera in memory when browsing support or statistics.
  // Native navigation can leave the tab while a modal is in the browser top layer.
  useEffect(() => {
    if (!visible) filterSheet.current?.close();
  }, [visible]);

  function toggle(id: string) {
    setSelectedSites([]);
    const next = new Set(activeLayers);
    if (next.has(id)) next.delete(id);
    else {
      if (id === "safe" || id === "bus") map?.getMap().closePopup();
      if (surfaces.some(item => item.id === id)) surfaces.forEach(item => next.delete(item.id));
      next.add(id);
    }
    setActiveLayers(next);
  }

  return <div className="map-workspace" aria-hidden={!visible || undefined} data-heatmap-source={slice.source} data-walking={walking} data-inspecting={inspecting}>
    <div className="map-canvas">
      <RealMap {...points} position={position.fix} onReady={setMap} onNotice={onNotice}
        activeTypes={filters.activeTypes} activeLayers={activeLayers} activeTimes={filters.activeTimes} />
      <div className="view-tools">
        <div className="zoom-tools">
          <button aria-label="Aumentar zoom" title="Aumentar zoom" onClick={() => map?.getMap().zoomIn()}><Plus /></button>
          <button aria-label="Diminuir zoom" title="Diminuir zoom" onClick={() => map?.getMap().zoomOut()}><Minus /></button>
        </div>
        <button aria-label="Ver município de São Paulo" title="Ver município de São Paulo" onClick={() => map?.showCity()}><Maximize /></button>
        <MapLocation position={position} zone={zone} />
      </div>
      <MapCredits />
    </div>
    <aside className="map-panel" aria-label="Explorar o mapa">
      <div className="map-tools">
        <District map={map} />
        <button aria-label="Filtros" title="Filtros de ocorrências" data-filtered={filtered} aria-describedby={filtered ? "active-filter" : undefined} aria-haspopup="dialog"
          onClick={() => filterSheet.current?.showModal()}><SlidersHorizontal size={20} /></button>
        {filtered && <span id="active-filter" className="sr-only">Filtros ativos na camada de risco</span>}
      </div>
      <div className="overlays">
        <h2>Mostrar no mapa</h2>
        {overlays.map(({ id, name, icon: Icon }) => <button key={id} data-layer={id} aria-label={name} aria-pressed={activeLayers.has(id)}
          title={name} onClick={() => toggle(id)}><Icon size={21} /><span>{name}</span><i aria-hidden /></button>)}
      </div>
      <div className="map-sheet" data-layers>
        {walking ? <div className="walk-header">
          <h2><Route size={21} />Rota a pé</h2>
          <button aria-label="Fechar rota" onClick={() => toggle("routes")}><X size={21} /></button>
        </div> : !inspecting && <>
          <h2>Camadas</h2>
          <div className="surfaces" role="group" aria-label="Camadas de calor">
            {surfaces.map(({ id, name, icon: Icon, label }) => <button key={id} aria-pressed={activeLayers.has(id)}
              aria-label={name} data-layer={id} onClick={() => toggle(id)}><Icon size={19} />{label}</button>)}
          </div>
        </>}
        <div key={walking ? "walk" : surface?.id ?? "off"} className="readings">
          {map && (support || bus?.groups) && <SupportLayer map={map.getMap()} sites={support} bus={bus} selection={selectedSites}
            onSelect={setSelectedSites} fix={position.fix} onRoute={site => {
              map.routeManager.show(site);
              toggle("routes");
            }} />}
          {!walking && !inspecting && surface?.id === "heat" && <RiskKey slice={slice} />}
          {!walking && !surface && !activeLayers.size && <p className="status-line">Escolha uma camada para explorar o mapa.</p>}
          {!inspecting && <MapDetails notices={notices} fix={position.fix} map={map} />}
          {!walking && !support && !bus && surface?.id === "heat" && <p className="map-hint">
            Toque no mapa para consultar a concentração de BOs de celulares da SSP-SP perto de um ponto.
          </p>}
        </div>
      </div>
      {!walking && !inspecting && <div className="route-action">
        <button className="primary-action" aria-label="Traçar rota" onClick={() => toggle("routes")}>
          <Route size={21} /> Traçar rota <ArrowRight size={20} />
        </button>
      </div>}
    </aside>
    <dialog ref={filterSheet} className="filter-dialog" aria-label="Filtros do mapa">
      <form method="dialog">
        <h2>Filtros do mapa</h2>
        <button aria-label="Fechar"><X size={22} /></button>
      </form>
      <MapFilterControls {...filters} />
    </dialog>
  </div>;
}
