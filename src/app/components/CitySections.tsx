import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown, ChevronRight, ClipboardList, Cross, Eye, EyeOff, LocateFixed,
  Pill, Plus, Search, Shield, ShoppingCart, X,
} from "lucide-react";
import { heatmapLoader } from "../../data/HeatmapLoader.js";
import { SP_CENTER, supportDate } from "../../map/city.js";
import L from "../../map/leafletSetup.js";
import { parsePoint } from "../../map/points.js";
import { MapFilterControls, type MapFilterProps } from "../MapFilters";
import { embedded, sendToApp } from "../nativeMap";
import "../../styles/city-sections.css";

type Place = { name: string; lat: number; lng: number };
type SupportPoint = Place & { type: string; id?: string; address?: string | null };
type SupportProps = {
  safePointsList: SupportPoint[];
  blockedSafePoints: Set<string>;
  toggleBlock: (name: string) => void;
  addCustomSafePoint: (point: SupportPoint) => void;
  addCustomRiskArea: (point: Place) => void;
  bottomSpace: number;
};

const categories = [
  { name: "Delegacias", label: "Delegacia", icon: Shield, types: ["delegacia", "del"] },
  { name: "Urgências", label: "Urgência", icon: Cross, types: ["urgencia", "hospital", "hosp"] },
  { name: "Farmácias", label: "Farmácia", icon: Pill, types: ["farmacia", "farm"] },
  { name: "Mercados", label: "Mercado", icon: ShoppingCart, types: ["mercado", "merc"] },
];
const pageSize = 15;
const searchText = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
const displayDate = (value?: string) => value?.slice(0, 10).split("-").reverse().join("/") || "—";
const distanceFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const distanceLabel = (m: number) => m < 1000 ? Math.round(m) + " m" : distanceFormat.format(m / 1000) + " km";

// GeoSampa mistura nomes em caixa alta com siglas de serviços.
function displayName(value: string) {
  if (value !== value.toUpperCase()) return value;
  return value.toLowerCase().replace(/\p{L}+/gu, word => {
    if (/^(da|das|de|do|dos|e)$/.test(word)) return word;
    if (/^(ama|upa|ubs|dp|ps|psm|ii|iii|iv|samu)$/.test(word)) return word.toUpperCase();
    return word[0].toUpperCase() + word.slice(1);
  });
}

function useDistanceOrigin() {
  const [origin, setOrigin] = useState<number[] | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!locating) return;
    let active = true;
    function finish(position?: number[]) {
      if (!active) return;
      active = false;
      setOrigin(position ?? null);
      setError(!position);
      setLocating(false);
    }
    if (embedded) {
      const onPosition = (event: Event) => finish((event as CustomEvent).detail);
      window.addEventListener("saifen:position", onPosition);
      const timer = window.setTimeout(finish, 12000);
      sendToApp({ type: "locate" });
      return () => {
        window.removeEventListener("saifen:position", onPosition);
        window.clearTimeout(timer);
      };
    }
    if (!navigator.geolocation) return finish();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => finish([coords.latitude, coords.longitude]),
      () => finish(),
      { maximumAge: 0, timeout: 10000 },
    );
    return () => { active = false; };
  }, [locating]);

  return { origin, locating, error, locate: () => setLocating(true) };
}

function PlaceForm({ risk, onSave }: {
  risk?: boolean;
  onSave: (place: Place, type: string) => string | void;
}) {
  const [status, setStatus] = useState("");
  return (
    <form className="city-form" autoComplete="off" onInput={() => setStatus("")} onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const point = parsePoint(String(fields.get("name")), String(fields.get("lat")), String(fields.get("lng")));
      if (!point) return setStatus("Informe nome e coordenadas válidas (latitude ±90°, longitude ±180°).");
      const error = onSave(point, String(fields.get("type")));
      if (error) return setStatus(error);
      form.reset();
      setStatus("Adicionado nesta sessão.");
    }}>
      <h3>{risk ? "Área de risco" : "Ponto de apoio"}</h3>
      <label className={risk ? "city-full" : undefined}>{risk ? "Descrição" : "Nome"}
        <input name="name" placeholder={risk ? "Descrição da área" : "Nome"} />
      </label>
      {!risk && <label>Tipo
        <select name="type">
          <option value="delegacia">Delegacia</option>
          <option value="hospital">Hospital</option>
          <option value="farmacia">Farmácia</option>
          <option value="mercado">Mercado</option>
        </select>
      </label>}
      <label>Latitude<input name="lat" placeholder="Lat" defaultValue={SP_CENTER[0]} /></label>
      <label>Longitude<input name="lng" placeholder="Lng" defaultValue={SP_CENTER[1]} /></label>
      <button type="submit" className="city-action">
        {risk ? "Cadastrar área de risco" : "Cadastrar ponto seguro"}
      </button>
      <p role="status">{status}</p>
    </form>
  );
}

export function SafePointsView({
  safePointsList, blockedSafePoints, toggleBlock, addCustomSafePoint, addCustomRiskArea, bottomSpace,
}: SupportProps) {
  const { origin, locating, error, locate } = useDistanceOrigin();
  const [limit, setLimit] = useState(pageSize);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todos");
  const forms = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const sorted = useMemo(() => {
    const [lat, lng] = origin ?? SP_CENTER;
    const start = L.latLng(lat, lng);
    return safePointsList.map(point => ({
      ...point,
      distance: start.distanceTo([point.lat, point.lng]),
      kind: categories.find(c => c.types.includes(point.type)),
    })).sort((a, b) => a.distance - b.distance);
  }, [origin, safePointsList]);

  const term = searchText(query);
  const results = sorted.filter(point =>
    (category === "Todos" || category === point.kind?.name) &&
    (!term || searchText(point.name + " " + (point.address ?? "")).includes(term))
  );
  const options = categories.filter(c => sorted.some(point => point.kind === c));
  const active = sorted.filter(point => !blockedSafePoints.has(point.name)).length;

  return (
    <div data-phone-list="points" className="city-page" style={{ paddingBottom: bottomSpace }}>
      <div className="city-inner">
        <header className="city-heading">
          <div>
            <h1>Pontos de apoio</h1>
            <p>{active} de {sorted.length} locais ativos no mapa</p>
          </div>
          <button className="city-add" aria-label="Adicionar local" onClick={() => {
            forms.current?.focus({ preventScroll: true });
            forms.current?.scrollIntoView({ block: "start" });
          }}><Plus size={22} /></button>
        </header>
        <div className="city-search">
          <Search size={19} aria-hidden />
          <input ref={search} placeholder="Buscar por nome ou endereço" aria-label="Buscar por nome ou endereço"
            value={query} onChange={e => { setQuery(e.target.value); setLimit(pageSize); }} />
          {query && <button aria-label="Limpar busca" onClick={() => { setQuery(""); search.current?.focus(); }}>
            <X size={18} />
          </button>}
        </div>
        <div className="city-categories" role="group" aria-label="Tipo de local">
          {["Todos", ...options.map(c => c.name)].map(name =>
            <button key={name} aria-pressed={name === category} onClick={() => { setCategory(name); setLimit(pageSize); }}>
              {name}
            </button>
          )}
        </div>
        <div className="city-origin">
          <span role="status">{error && "GPS indisponível. "}Distâncias {origin ? "da última posição" : "do centro de SP"}</span>
          <button onClick={locate} disabled={locating}>
            <LocateFixed size={17} aria-hidden />{locating ? "Localizando…" : origin ? "Atualizar posição" : "Usar localização"}
          </button>
        </div>
        <ul aria-label="Locais por distância">
          {results.slice(0, limit).map((point, index) => {
            const blocked = blockedSafePoints.has(point.name);
            const Icon = point.kind?.icon ?? Shield;
            const label = "place-" + index;
            return (
              <li key={point.id || point.name} className="city-place" data-blocked={blocked}>
                <div className="city-kind" data-kind={point.kind?.types[0]}><Icon size={20} aria-hidden /></div>
                <div>
                  <h3 id={label}>{point.id ? displayName(point.name) : point.name}</h3>
                  <p>{point.id ? displayName(point.address || "Endereço não informado") : "Nesta sessão"}</p>
                  <div className="city-meta">
                    <strong>{distanceLabel(point.distance)}</strong> · {blocked ? "Oculto no mapa" : point.kind?.label ?? point.type}
                  </div>
                </div>
                <button aria-label={blocked ? "Mostrar no mapa" : "Ocultar no mapa"} aria-describedby={label} onClick={() => toggleBlock(point.name)}>
                  {blocked ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </li>
            );
          })}
        </ul>
        {!results.length && <div className="city-empty" role="status">
          <p>Nenhum local encontrado.</p>
          <button onClick={() => { setQuery(""); setCategory("Todos"); setLimit(pageSize); }}>Limpar filtros</button>
        </div>}
        {results.length > limit && <button className="city-more" onClick={() => setLimit(limit + pageSize)}>
          Ver mais locais ({results.length - limit}) <ChevronDown size={16} />
        </button>}
        <p className="city-note">GeoSampa · {displayDate(supportDate)} · Distâncias em linha reta</p>
        <section className="city-register">
          <h2 ref={forms} tabIndex={-1}>Adicionar local</h2>
          <p>Os locais ficam no mapa só nesta sessão. Confira as coordenadas antes de cadastrar.</p>
          <div className="city-pair">
            <PlaceForm onSave={(place, type) => {
              if (safePointsList.some(p => p.name.toLowerCase() === place.name.toLowerCase())) {
                return "Já existe um ponto com esse nome.";
              }
              addCustomSafePoint({ ...place, type });
            }} />
            <PlaceForm risk onSave={addCustomRiskArea} />
          </div>
        </section>
      </div>
    </div>
  );
}

type Summary = {
  total_incidents: number;
  source?: string;
  by_crime_type?: Record<string, number>;
  by_period?: Record<string, number>;
  date_range?: { min?: string; max?: string };
};

const crimeTypes = [
  { id: "furto", label: "Furto" },
  { id: "roubo", label: "Roubo" },
  { id: "outros", label: "Outros" },
];
const periods = [
  { id: "manha", label: "Manhã" },
  { id: "tarde", label: "Tarde" },
  { id: "noite", label: "Noite" },
  { id: "madrugada", label: "Madrugada" },
];
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

function Statistics({ summary }: { summary: Summary }) {
  const total = summary.total_incidents;
  const { min, max } = summary.date_range ?? {};
  const periodCounts = periods.map(({ id, label }) => ({ label, count: summary.by_period?.[id] }));
  const peak = Math.max(0, ...periodCounts.map(p => p.count ?? 0));
  const crimes = crimeTypes.map(({ id, label }) => {
    const count = summary.by_crime_type?.[id];
    return { id, label, count, share: total && count ? count / total : 0 };
  });
  const unknown = summary.by_period?.None;

  return (
    <>
      <p>SSP-SP{min || max ? " · " : ""}
        {min && max ? displayDate(min) + " a " + displayDate(max) :
          max ? "Até " + displayDate(max) : min ? "Desde " + displayDate(min) : null}
      </p>
      <div className="city-total">
        <strong>{total.toLocaleString("pt-BR")}</strong>
        <span>{summary.source === "celulares" ? "BOs de celulares subtraídos" : "Boletins de ocorrência"}</span>
      </div>
      <div className="city-pair">
        {summary.by_period && <section className="city-period">
          <h2>Por período</h2>
          <ul>
            {periodCounts.map(({ label, count }) => (
              <li key={label} data-peak={peak > 0 && count === peak}>
                <strong>{count?.toLocaleString("pt-BR") ?? "—"}</strong>
                <i aria-hidden style={{ height: peak && count ? (count / peak) * 100 : 0 }} />
                {label}
              </li>
            ))}
          </ul>
          {!!unknown && <p className="city-note">{unknown.toLocaleString("pt-BR")} sem período informado</p>}
        </section>}
        {summary.by_crime_type && <section className="city-crimes">
          <h2>Por tipo de crime</h2>
          <div className="city-stack" aria-hidden>
            {crimes.map(c => <i key={c.id} data-crime={c.id} style={{ width: c.share * 100 + "%" }} />)}
          </div>
          <ul>
            {crimes.map(({ id, label, count, share }) => (
              <li key={id}>
                <i aria-hidden data-crime={id} />{label}
                <strong>{count?.toLocaleString("pt-BR") ?? "—"}</strong>
                <span>{total && count != null ? percent.format(share) : "—"}</span>
              </li>
            ))}
          </ul>
        </section>}
      </div>
      <p className="city-note">Os números incluem todos os boletins georreferenciados da base. Os filtros alteram apenas o mapa.</p>
    </>
  );
}

export function StatsView({ bottomSpace, onQuestionnaire, ...filters }: MapFilterProps & {
  bottomSpace: number; onQuestionnaire: () => void;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    heatmapLoader.loadSummary().then(data => {
      if (!Number.isSafeInteger(data?.total_incidents) || data.total_incidents < 0) throw new Error();
      if (active) setSummary(data);
    }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [attempt]);

  return (
    <div data-phone-list="stats" className="city-page" style={{ paddingBottom: bottomSpace }}>
      <div className="city-inner">
        <h1>Ocorrências em São Paulo</h1>
        {summary ? <Statistics summary={summary} /> : (
          <div role="status" className="city-empty">
            {unavailable ? <>
              <p>Não foi possível carregar os dados.</p>
              <button onClick={() => { setUnavailable(false); setAttempt(attempt + 1); }}>Tentar de novo</button>
            </> : "Carregando dados…"}
          </div>
        )}
        <button className="city-questionnaire" onClick={onQuestionnaire}>
          <ClipboardList size={20} aria-hidden />Questionário opcional<ChevronRight size={18} aria-hidden />
        </button>
        <MapFilterControls {...filters} />
      </div>
    </div>
  );
}
