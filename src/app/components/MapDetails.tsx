import { useLayoutEffect, useState } from "react";
import { embedded, sendToApp, type MapFix } from "../nativeMap";
import type { CrimeMap } from "../../map/CrimeMap.js";
import type { PointGroup, SupportPoint } from "../support";
import { RAMPS } from "../../map/heatZones.js";

type Mode = "zones" | "stations" | "bridges";
type Notice = {
  text: string; action?: string; run?: () => void; note?: string;
  mode?: Mode; period?: number; periods?: string[] | null;
  change?: (mode: Mode, period?: number) => void;
  sites?: string[]; inspect?: (index: number) => void;
};
type Option = {
  minutes: number; meters: number; startGap: number; endGap: number; streets: string[]; highMeters: number; coverage: number;
  activity: number | null; activityCoverage: number;
  meanDensity: number | null; lighting: number; flowMeters: number; passages: number | null;
};
const reasons = {
  lower: "Menor exposição estimada",
  shortest: "A mais curta tem menor exposição estimada",
  tie: "Exposição semelhante entre as opções",
  coverage: "Poucos dados para comparar a exposição",
  single: "Só um percurso viável. Sem comparação.",
  unavailable: "Dados locais indisponíveis. Sem comparação.",
};
type Walk = { selected: number; destination?: string | null; error?: string; busy: boolean; active: number; result?: {
  departure: number; options: Option[]; recommended: number; reason: keyof typeof reasons;
  sources?: { from: string; to: string; lightDate: string; year: number };
} };
export type Notices = Partial<Record<"luz" | "flow", Notice | null> & {
  routes: Walk | null; safe: SupportPoint[] | null;
  bus: (Notice & { groups?: PointGroup[]; accessed?: string }) | null;
}>;

export function Source({ href, children }: { href: string; children: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" onClick={event => {
    if (!embedded) return;
    event.preventDefault();
    sendToApp({ type: "mapSource", url: href });
  }}>{children}</a>;
}

const distance = (meters: number) => meters < 5000 ? Math.round(meters).toLocaleString("pt-BR") + " m" :
  (meters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " km";
const percent = (value: number) => Math.round(value * 100) + "%";
const date = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const timeOfDay = (value: number) => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, "0")).join(":");

function WalkingPanel({ walk, map, fix }: { walk: Walk; map: CrimeMap; fix?: MapFix | null }) {
  const { selected, destination, result, busy, error, active } = walk;
  const [departure, setDeparture] = useState("");
  const manager = map.routeManager;
  const needsOrigin = !selected || (selected === 1 && !!destination);
  const place = destination && <div className="walk-destination">B · {destination}</div>;
  const newRoute = () => {
    setDeparture("");
    manager.reset();
  };
  useLayoutEffect(() => {
    if (selected === 2 || destination) manager.fitVisibleRoute();
  }, [manager, selected, destination, result, active]);
  if (result) {
    const { sources, options, recommended, reason } = result;
    const route = options[active];
    const compared = reason === "lower" || reason === "shortest";
    const reference = options[active === 0 ? 1 : 0];
    const lowerIncidence = recommended === active && reference && route.meanDensity !== null &&
      reference.meanDensity !== null && route.meanDensity < reference.meanDensity;
    const extra = Math.round(route.meters - options[0].meters);
    return (
      <section aria-label="Rota a pé" className="map-info walk-info">
        <div className="map-info-row">
          <strong role="status">{compared && active !== recommended ? "Outra opção a pé" : reasons[reason]}
            {reason === "lower" && active === recommended && extra > 0 && <span> · +{extra} m</span>}
          </strong>
          <button onClick={newRoute}>Nova rota</button>
        </div>
        {place}
        {options.length > 1 ? <div role="group" aria-label="Comparar caminhos" className="walk-options">
          {options.map((item, i) => (
            <button key={i} aria-pressed={active === i} onClick={() => manager.choose(i)}>
              <b>{compared && i === recommended ? "Sugerida" : i === 0 ? "Mais curta" : "Alternativa " + i}</b>
              <span>{distance(item.meters)} · {item.minutes} min</span>
            </button>
          ))}
        </div> : <div>{distance(route.meters)} · cerca de {route.minutes} min a pé</div>}
        {Math.max(route.startGap, route.endGap) >= 10 && <small role="status">
          Acesso até a via fora do cálculo · A {route.startGap} m · B {route.endGap} m.
        </small>}
        {sources && <div className="walk-metrics" aria-live="polite">
          <span>Incidência média de BOs</span>
          <b>{route.meanDensity == null ? "Sem dados" :
            route.meanDensity.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " / 1"}</b>
          <span>Luz cadastrada a até 35 m</span><b>{percent(route.lighting)}</b>
          <span>Pedestres em pontes · {sources.year}</span><b>{route.passages === null ? "Sem medição" :
            Math.round(route.passages).toLocaleString("pt-BR") + "/h em " + distance(route.flowMeters)}</b>
        </div>}
        <details key={active}>
          <summary>Trajeto e critérios · {timeOfDay(result.departure)}</summary>
          {route.streets.length > 0 && <p>{route.streets.join(" → ")}</p>}
          {sources && <>
            <p>BOs de celulares · {date(sources.from)} a {date(sources.to)}. A grade geral cobre {percent(route.coverage)} do percurso. {route.coverage > 0 && <>Distância em faixas alta ou crítica · {distance(route.highMeters)}.</>}</p>
            {route.meanDensity !== null && <p>A incidência é o peso médio do KDE nos trechos cobertos, sem estimativa de probabilidade individual. {lowerIncidence && compared && <>O trajeto selecionado tem menor densidade média de BOs que a outra opção ({reference.meanDensity!.toFixed(3).replace(".", ",")}).</>}</p>}
            <p>Comparamos a exposição ao longo de todo o caminho, incluindo a distância extra. Consideramos desvios de até 35% e no máximo 900 m.</p>
            <p>O cadastro de {date(sources.lightDate)} indica a proximidade dos postes. O funcionamento é desconhecido. A iluminação tem mais peso das 18h às 6h.</p>
            <p>A Ciclocidade contou pedestres em pontes e viadutos em {sources.year}. Só aplicamos a média do turno nas travessias confirmadas entre 7h e 10h ou 17h e 20h.</p>
            <p>OD 2023/24 · {route.activity === null ? "Amostra insuficiente nas zonas e horários do trajeto." :
              <>As zonas com dados cobrem {percent(route.activityCoverage)} do caminho. Média de {Math.round(route.activity).toLocaleString("pt-BR")} partidas e chegadas a pé por km² nas faixas de seis horas da passagem, em dia útil.</>} A pesquisa e as entradas de estações não medem pedestres na rua e ficam fora da pontuação.</p>
          </>}
          <p>Ajuste à via · saída {route.startGap} m, destino {route.endGap} m. Apenas o percurso traçado entra na estimativa.</p>
          <p><Source href="https://routing.openstreetmap.de/about.html">OSRM/FOSSGIS</Source> · Estimativa sem garantia de segurança.</p>
        </details>
      </section>
    );
  }
  const undo = selected > 0 && <button onClick={busy ? newRoute : () => manager.reset(selected - 1)}>
    {busy ? "Cancelar" : "Desfazer"}
  </button>;
  return (
    <section aria-label="Rota a pé" className="map-info walk-info">
      <div className="map-info-row">
        <strong role="status">
          {busy ? "Comparando caminhos…" : needsOrigin ? "A · Toque no mapa para marcar a saída" :
            selected === 1 ? "B · Toque no destino" : "A → B · A pé"}
        </strong>
        {needsOrigin && fix && <button onClick={() => manager.select(fix)}>Usar GPS como saída</button>}
        {!needsOrigin && undo}
      </div>
      {needsOrigin && place ? <div className="map-info-row">{place}{undo}</div> : place}
      {selected === 2 && !busy && <div className="map-info-row">
        <label className="walk-departure">Saída em SP
          <span className="walk-time">
            <input type="time" aria-label="Hora de saída em São Paulo" value={departure}
              onChange={e => setDeparture(e.target.value)} />
            {!departure && <span>Agora ▾</span>}
          </span>
        </label>
        <button className="walk-submit" onClick={() => manager.calculate(departure)}>Calcular a pé</button>
      </div>}
      {error && <div role="alert">{error}</div>}
      {selected === 2 && <small>Ao calcular, o <Source href="https://routing.openstreetmap.de/about.html">OSRM/FOSSGIS</Source> recebe e registra a saída, o destino e, se necessário, um ponto público de desvio.</small>}
    </section>
  );
}

function FlowControls({ row }: { row: Notice }) {
  const modes = [["zones", "Zonas"], ["bridges", "Pontes"], ["stations", "Estações"]] as const;
  return <>
    <div className="flow-controls">
      <div role="group" aria-label="Fonte do fluxo">
        {modes.map(([mode, label]) => <button key={mode} aria-pressed={row.mode === mode}
          onClick={() => { if (row.mode !== mode) row.change?.(mode); }}>{label}</button>)}
      </div>
      {row.periods && <select aria-label="Período do fluxo" value={row.period}
        onChange={event => row.change?.(row.mode!, Number(event.target.value))}>
        {row.periods.map((item, i) => <option key={item} value={i}>{item}</option>)}
      </select>}
    </div>
    {row.sites && <select value="" className="flow-sites" aria-label="Consultar local do fluxo"
      onChange={event => row.inspect?.(Number(event.target.value))}>
      <option value="" disabled>{row.mode === "stations" ? "Consultar estação" : "Consultar ponte ou viaduto"} ({row.sites.length})</option>
      {row.sites.map((site, i) => <option key={i} value={i}>{site}</option>)}
    </select>}
  </>;
}

const NAMES = { luz: "Luz", bus: "Ônibus", flow: "Fluxo" };

export function MapDetails({ notices, map, fix }: {
  notices: Notices; map: CrimeMap | null; fix?: MapFix | null;
}) {
  const rows = (Object.keys(NAMES) as Array<keyof typeof NAMES>).filter(id => notices[id]);
  return (
    <div className="map-details">
      {map && notices.routes ? <WalkingPanel walk={notices.routes} map={map} fix={fix} /> :
        rows.length > 0 && <section className="map-info" aria-label="Dados visíveis">
          {rows.map(id => {
            const row = notices[id]!;
            return <div key={id} data-info={id}><div className="map-info-row">
              <span role="status"><b>{row.mode === "stations" ? "PASSAGEIROS" : row.mode ? "PEDESTRES" : NAMES[id]}</b> {row.text}</span>
              {row.action && <button onClick={row.run}>{row.action}</button>}
            </div>
            {row.note && (id === "luz" || id === "flow") &&
              <div className="heat-key"><span>Menor</span><i style={{ background: "linear-gradient(to right, " + RAMPS[id].join(",") + ")" }}/><span>Maior</span></div>}
            {row.mode && <FlowControls row={row} />}
            {row.note && <small>{row.note}</small>}
            </div>;
          })}
          {rows.some(id => id !== "flow") && <small>
            {notices.bus?.accessed ? "GeoSampa · Paradas em " + date(notices.bus.accessed) : "Prefeitura de São Paulo · GeoSampa"}
            {" · "}<Source href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Source>
          </small>}
        </section>}
    </div>
  );
}

export function MapCredits() {
  return (
    <div className="map-credits">
      <Source href="https://www.openstreetmap.org/copyright">© OpenStreetMap</Source>
      <Source href="https://www.openstreetmap.org/fixthemap">Corrigir mapa</Source>
    </div>
  );
}
