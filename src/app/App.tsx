import { useState, useEffect, useMemo } from "react";
import { ChartNoAxesColumn, Clock3, Map, ShieldCheck } from "lucide-react";
import Questionnaire from "./components/Questionnaire";
import { SafePointsView, StatsView } from "./components/CitySections";
import { MapWorkspace } from "./components/MapWorkspace";
import { useMapZone } from "./components/MapLocation";
import { useMapFilters } from "./MapFilters";
import { supportPoints } from "../map/city.js";
import { embedded, sendToApp } from "./nativeMap";
import fontLicense from "../assets/fonts/OFL.txt?raw";

const tabs = [
  { id: "mapa", icon: Map, label: "Mapa" },
  { id: "pontos", icon: ShieldCheck, label: "Apoio" },
  { id: "stats", icon: ChartNoAxesColumn, label: "Dados" },
] as const;
type Tab = (typeof tabs)[number]["id"];
type LocalPoint = { name: string; lat: number; lng: number };

const clock = new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" });

function Masthead() {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setTime(new Date()), 10000);
    return () => window.clearInterval(id);
  }, []);
  return <header className="masthead">
    <div className="wordmark">
      <svg viewBox="0 0 32 36" width="30" height="34" fill="currentColor" aria-hidden>
        <path fillRule="evenodd" d="M16 1 30 6v10q0 12-14 19Q2 28 2 16V6zm7 8-15 7 6.5 1.5L16 24z" />
      </svg>SAIFEN
    </div>
    <time dateTime={time.toISOString()}><Clock3 size={16} />São Paulo <b>{clock.format(time)}</b></time>
  </header>;
}

export default function App() {
  const zone = useMapZone();
  const filters = useMapFilters();
  const [questionnaire, setQuestionnaire] = useState(false);
  const [tab, setTab] = useState<Tab>("mapa");
  const [layers, setLayers] = useState(new Set(["heat"]));
  const [blocked, setBlocked] = useState(new Set<string>());
  const [places, setPlaces] = useState<(LocalPoint & { type: string })[]>([]);
  const [areas, setAreas] = useState<LocalPoint[]>([]);
  const points = useMemo(() => [...supportPoints, ...places], [places]);

  useEffect(() => {
    if (!embedded) return;
    function change(event: Event) {
      const next = (event as CustomEvent).detail;
      if (tabs.some(item => item.id === next)) setTab(next);
    }
    window.addEventListener("saifen:tab", change);
    sendToApp({ type: "ready" });
    return () => window.removeEventListener("saifen:tab", change);
  }, []);

  function toggleBlock(name: string) {
    setBlocked(previous => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  }

  return (
    <div className="saifen" data-embedded={embedded || undefined}>
      {!embedded && <Masthead />}
      <main className="workspace">
        <MapWorkspace visible={tab === "mapa"} zone={zone} activeLayers={layers} setActiveLayers={setLayers}
          blockedSafePoints={blocked} customSafePoints={places} customRiskAreas={areas} filters={filters} />
        {tab === "pontos" && <SafePointsView safePointsList={points} blockedSafePoints={blocked}
          addCustomSafePoint={point => setPlaces(old => [...old, point])} toggleBlock={toggleBlock}
          addCustomRiskArea={area => setAreas(old => [...old, area])} bottomSpace={0} />}
        {tab === "stats" && <StatsView {...filters} bottomSpace={0} onQuestionnaire={() => setQuestionnaire(true)} />}
      </main>
      {!embedded && <nav data-bottom-nav aria-label="Principal">
        {tabs.map(({ id, label, icon: Icon }) =>
          <button key={id} aria-label={label} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            <Icon size={21} aria-hidden />{label}
          </button>)}
      </nav>}
      {questionnaire && <Questionnaire active={!embedded || tab === "stats"} onComplete={() => setQuestionnaire(false)} />}
      <template id="jetbrains-mono-license">{fontLicense}</template>
    </div>
  );
}
