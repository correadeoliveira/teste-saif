import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BusFront, ChevronRight, Cross, MapPin, Route, Shield, X } from "lucide-react";
import type { Map as LeafletMap, LatLng } from "leaflet";
import L from "../../map/leafletSetup.js";
import { supportDate } from "../../map/city.js";
import { expandBusGroup, groupSupportPoints } from "../../map/supportGroups.js";
import { categories, displayDate, displayName, distanceLabel, type PointGroup, type SupportPoint } from "../support";
import type { MapFix } from "../nativeMap";
import { Source, type Notices } from "./MapDetails";
import "../../styles/support.css";

const types = {
  bus: { icon: BusFront, name: "Paradas" },
  delegacia: { icon: Shield, name: "Delegacias", label: "Só delegacias" },
  urgencia: { icon: Cross, name: "Urgências", label: "Só urgências" },
  local: { icon: MapPin, name: "Meus", label: "Só meus pontos" },
};
type Kind = keyof typeof types;
type SupportKind = Exclude<Kind, "bus">;
type Filter = SupportKind | "all";
type Select = (points: SupportPoint[]) => void;

const kindOf = (site: SupportPoint): Kind =>
  site.type === "bus" ? "bus" : !site.id ? "local" : site.type === "urgencia" ? "urgencia" : "delegacia";
function nameOf(site: SupportPoint) {
  if (!site.id) return site.name;
  // GeoSampa sometimes leaves an empty street number or a zero after the comma.
  const name = site.type === "bus" ? site.name.trim().replace(/\s+,/g, ",").replace(/,\s*0?$/, "") : site.name;
  return displayName(name);
}

function categoryOf(site: SupportPoint) {
  if (site.type === "bus") return "Parada de ônibus";
  if (site.type === "hospital") return "Hospital";
  return categories.find(item => item.types.includes(site.type))?.label ?? "Apoio";
}
const labelOf = (site: SupportPoint) => site.id ? categoryOf(site) : "Meu ponto · " + categoryOf(site);
const keyOf = (site: SupportPoint) => site.type === "bus" ? "bus:" + site.id : site.id ?? "local:" + site.name;
const noSites: SupportPoint[] = [];
const noGroups: PointGroup[] = [];
const canExpand = (map: LeafletMap, points: SupportPoint[]) => expandBusGroup(points, map.getZoom(), map.getMaxZoom());

function SymbolFor({ kind, size = 18 }: { kind: Kind; size?: number }) {
  const Icon = types[kind].icon;
  return <Icon data-symbol={kind} size={size} strokeWidth={2.3} aria-hidden />;
}

// Leaflet owns projection and panning. The button remains a real, focusable DOM
// control, and React escapes both municipal and user-provided names.
function SupportPin({ map, group, selected, showCaption, onSelect }: {
  map: LeafletMap; group: PointGroup; selected: boolean; showCaption: boolean; onSelect: Select;
}) {
  const [node] = useState(() => document.createElement("div"));
  const { center, points } = group;
  const single = points.length === 1;
  const stop = points[0].type === "bus";
  const kinds: Kind[] = stop ? ["bus"] : [...new Set(points.map(kindOf))].sort();
  const kind = kinds.length === 1 ? kinds[0] : "mixed";
  const title = single ? labelOf(points[0]) + " · " + nameOf(points[0]) + (stop ? " · Código " + points[0].id : "") :
    stop ? points.length + " paradas de ônibus · " + (canExpand(map, points) ? "Aproximar" : "Ver lista") :
    points.length + " pontos de apoio · " + kinds.map(key => types[key].name).join(", ");

  useLayoutEffect(() => {
    L.DomEvent.disableClickPropagation(node);
    const marker = L.marker([center.lat, center.lng], {
      keyboard: false, interactive: false, zIndexOffset: selected ? 900 : 0,
      icon: L.divIcon({ html: node, className: "support-anchor", iconSize: [44, 44] }),
    }).addTo(map);
    return () => { marker.remove(); L.DomEvent.off(node); };
  }, [map, node, center.lat, center.lng, selected]);

  return createPortal(
    <button type="button" className="support-pin" data-site={keyOf(points[0])} data-kind={kind} data-count={single ? undefined : points.length}
      aria-label={title} title={title} aria-pressed={selected} onClick={event => {
        // A zoom or a detail card can remove this marker before Leaflet handles the click.
        event.stopPropagation();
        onSelect(points);
      }}>
      <span className="support-sign">
        {stop ? <svg data-symbol="bus" width="20" height="20" viewBox="0 0 24 24" aria-hidden>
          <use href="#saifen-bus-front" />
        </svg> : kinds.map(key => <SymbolFor key={key} kind={key} size={kinds.length > 1 ? 14 : 19} />)}
        {!single && <b>{points.length.toLocaleString("pt-BR")}</b>}
      </span>
      {single && <span className="support-caption" data-visible={showCaption}>{nameOf(points[0])}</span>}
    </button>, node);
}

function SupportMarkers({ map, sites, stops, selection, onSelect }: {
  map: LeafletMap; sites: SupportPoint[]; stops: PointGroup[]; selection: SupportPoint[]; onSelect: Select;
}) {
  const [viewport, setViewport] = useState(() => ({ zoom: map.getZoom(), blocked: [] as DOMRect[] }));
  const { zoom, blocked } = viewport;
  useLayoutEffect(() => {
    const canvas = map.getContainer();
    const workspace = canvas.closest(".map-workspace")!;
    // Avoid presenting a control under another control or outside the clipped map.
    const controls = workspace.querySelectorAll<HTMLElement>(
      ".map-panel, .district-picker, .map-tools > button, .map-credits, .overlays, .view-tools, .map-location [role=status]"
    );
    function refresh() {
      const blocked = Array.from(controls, el => el.getBoundingClientRect()).filter(box => box.width && box.height);
      setViewport({ zoom: map.getZoom(), blocked });
    }
    refresh();
    const observer = new ResizeObserver(refresh);
    controls.forEach(el => observer.observe(el));
    map.on("moveend", refresh);
    return () => { observer.disconnect(); map.off("moveend", refresh); };
  }, [map, selection]);
  const groups: PointGroup[] = useMemo(() => groupSupportPoints(sites,
    (point: SupportPoint) => map.project(point, zoom), zoom <= 12 ? 64 : 46), [sites, map, zoom]);
  const box = map.getContainer().getBoundingClientRect();
  function fits(left: number, top: number, right: number, bottom: number) {
    return left >= box.left && right <= box.right && top >= box.top && bottom <= box.bottom &&
      blocked.every(r => right <= r.left || left >= r.right || bottom <= r.top || top >= r.bottom);
  }
  function locate(group: PointGroup) {
    const center = map.latLngToContainerPoint(group.center);
    return { group, x: center.x + box.left, y: center.y + box.top };
  }
  const visible = groups.map(locate).filter(({ x, y }) => fits(x - 22, y - 22, x + 22, y + 22));
  if (selection[0]?.type === "bus") {
    // Keep the exact chosen stop in focus, even at a shared platform.
    return <SupportPin map={map} group={{ center: selection[0], points: selection }} selected showCaption onSelect={onSelect} />;
  }
  if (!selection.length && stops.length) {
    const buses = stops.map(locate).filter(({ x, y }) => fits(x - 22, y - 22, x + 22, y + 22) &&
      visible.every(other => Math.abs(other.x - x) >= 44 || Math.abs(other.y - y) >= 44));
    visible.push(...buses);
  }
  return visible.map(({ group, x, y }, i) => {
    // The optional name below the button needs its own clear space.
    const site = group.points[0];
    const showNames = site.type === "bus" ? zoom >= 17 : zoom >= 14 || !site.id;
    const isolated = group.points.length === 1 && showNames && fits(x - 90, y + 22, x + 90, y + 50) &&
      visible.every((other, j) => i === j || Math.abs(other.x - x) > 180 || Math.abs(other.y - y) > 72);
    return <SupportPin key={keyOf(group.points[0])} map={map} group={group} onSelect={onSelect}
      showCaption={isolated} selected={selection.some(point => group.points.includes(point))} />;
  });
}

export function SupportLayer({ map, sites, bus, selection, onSelect, onRoute, fix }: {
  map: LeafletMap; sites?: SupportPoint[] | null; bus?: Notices["bus"]; selection: SupportPoint[]; onSelect: Select;
  onRoute: (site: SupportPoint) => void; fix: MapFix | null;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const previous = useRef<{ center: LatLng; zoom: number; site: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const local = sites?.some(site => !site.id);
  const filtered = useMemo(() => !sites ? noSites : filter === "all" ? sites : sites.filter(site => kindOf(site) === filter), [filter, sites]);
  const current = selection.length === 1 ? selection[0] : null;
  const choices: SupportKind[] = local ? ["delegacia", "urgencia", "local"] : ["delegacia", "urgencia"];
  const busSelected = selection[0]?.type === "bus";
  const distance = current && fix ? L.latLng(fix).distanceTo(current) : null;

  useEffect(() => {
    if (filter === "local" && !local) setFilter("all");
    if (selection.some(site => site.type !== "bus" && !filtered.includes(site))) onSelect([]);
  }, [sites, selection, onSelect, filtered, filter, local]);

  useEffect(() => {
    if (!selection.length) return;
    const close = () => onSelect([]);
    // Opening the sheet can move the map as Leaflet resizes. Only dismiss
    // on user navigation, not on the automatic change of viewport.
    map.on("click dragstart popupopen navigate", close);
    return () => { map.off("click dragstart popupopen navigate", close); };
  }, [map, selection, onSelect]);

  useLayoutEffect(() => {
    if (!selection.length) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest(".readings")?.scrollTo(0, 0);
  }, [selection]);

  function select(points: SupportPoint[]) {
    map.closePopup();
    if (canExpand(map, points)) {
      map.setView(points[0], Math.min(map.getMaxZoom(), map.getZoom() + 2), { animate: false });
      return;
    }
    if (!selection.length) {
      previous.current = { center: map.getCenter(), zoom: map.getZoom(), site: keyOf(points[0]) };
    }
    const zoom = points.length === 1 ? Math.max(points[0].type === "bus" ? 17 : 15, map.getZoom()) : map.getZoom();
    map.setView(points[0], zoom, { animate: false });
    onSelect(points);
  }

  function close() {
    onSelect([]);
    const view = previous.current;
    if (!view) return;
    map.setView(view.center, view.zoom, { animate: false });
    requestAnimationFrame(() => {
      const pins = map.getContainer().querySelectorAll<HTMLButtonElement>(".support-pin");
      Array.from(pins).find(pin => pin.dataset.site === view.site)?.focus({ preventScroll: true });
    });
  }

  return <>
    {bus && <svg width="0" height="0" className="absolute" aria-hidden>
      <defs><BusFront id="saifen-bus-front" size={24} strokeWidth={2.3} /></defs>
    </svg>}
    <SupportMarkers map={map} sites={filtered} stops={bus?.groups ?? noGroups} selection={selection} onSelect={select} />
    {!selection.length ? sites && <section data-info="safe" className="support-key" aria-label="Tipos de apoio">
      <div role="group" aria-label="Filtrar pontos de apoio">
        <button aria-label="Todos os pontos" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Todos</button>
        {choices.map(kind => <button key={kind} aria-label={types[kind].label} aria-pressed={filter === kind}
          onClick={() => setFilter(kind)}><SymbolFor kind={kind} size={16} />{types[kind].name}</button>)}
      </div>
      <p role="status">{!filtered.length ? "Nenhum local ativo. Confira os pontos ocultos em Apoio." :
        "Ícone abre detalhes · Número abre lista"}</p>
      <small>Polícia Civil e saúde · GeoSampa · <Source href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA</Source></small>
    </section> :
      <section className="support-card" data-stop={busSelected || undefined} aria-label={current ? "Detalhes do local" : "Locais agrupados"}
        onKeyDown={event => { if (event.key === "Escape") close(); }}>
        <header>
          <h2 tabIndex={-1} ref={heading}>
            {current ? <><SymbolFor kind={kindOf(current)} />{labelOf(current)}</> :
              busSelected ? <><SymbolFor kind="bus" />{selection.length} paradas de ônibus</> : selection.length + " pontos de apoio"}
          </h2>
          <button aria-label="Fechar detalhes" onClick={close}><X size={20} /></button>
        </header>
        {current ? <>
          <div className="support-body">
            <h3>{nameOf(current)}</h3>
            {busSelected && <p>Código {current.id}</p>}
            {current.address && <p>{displayName(current.address)}</p>}
            {distance !== null && <p>{distanceLabel(distance)} em linha reta da sua posição</p>}
            <small>{busSelected ? <>GeoSampa · {displayDate(bus?.accessed)} · Sem previsão de chegada</> : current.id ? <>GeoSampa · {displayDate(supportDate)} · Horário não verificado</> : "Adicionado por você nesta sessão"}</small>
          </div>
          <button className="primary-action" aria-label="Traçar rota até aqui" onClick={() => onRoute({ ...current, name: nameOf(current) })}>
            <Route size={20} />Traçar rota até aqui
          </button>
        </> : <div className="support-options">
          {selection.map(site => <button key={keyOf(site)} className="support-choice" onClick={() => select([site])}>
            <SymbolFor kind={kindOf(site)} />
            <span><strong>{nameOf(site)}</strong><small>{busSelected ? "Código " + site.id : labelOf(site)}{site.address && " · " + displayName(site.address)}</small></span>
            <ChevronRight size={16} />
          </button>)}
        </div>}
      </section>}
  </>;
}
