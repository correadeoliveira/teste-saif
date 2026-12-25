import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Shield, AlertTriangle, MapPin, Filter,
  X, Bus, Activity, Clock, BarChart3,
  Cross, Pill, ShoppingCart, Lightbulb,
  Eye, Navigation, Route, Footprints
} from "lucide-react";
import Questionnaire from "./components/Questionnaire";
import { RealMap } from "./components/RealMap";
import { MapLocation, useMapPosition, useMapZone } from "./components/MapLocation";
import { SP_CENTER, supportPoints, neighborhoods } from "../map/city.js";
import type { CrimeMap } from "../map/CrimeMap.js";
import { MapDetails, type Notices } from "./components/MapDetails";
import { heatmapLoader } from "../data/HeatmapLoader.js";
import { parsePoint } from "../map/points.js";
import { embedded, sendToApp } from "./nativeMap";

// ── PHOSPHOR AMBER PALETTE ──────────────────────────────────────────────────
const G = {
  bright:  "#ffcb00",
  mid:     "#d9a600",
  dim:     embedded ? "#c7a950" : "#8a6d00",
  faint:   "#3d3000",
  bg:      "#0a0800",
  panel:   "#0f0c00",
  border:  "rgba(255,203,0,0.16)",
  glow:    "rgba(255,203,0,0.6)",
  danger:  "#ff2200",
  warn:    "#ff7a1a",
  blue:    "#0099ff",
  scanline:"rgba(0,0,0,0.08)",
};

// Distance calculation
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  return R * c;
}

const CRIME_TYPES = [
  { id: "furto", label: "furto" },
  { id: "roubo", label: "roubo" },
  { id: "outros", label: "outros" },
];
const TIME_SLOTS = [
  { id: "manha", label: "manhã" },
  { id: "tarde", label: "tarde" },
  { id: "noite", label: "noite" },
  { id: "madrugada", label: "madrugada" },
];

const FILTER_STORAGE_KEY = "saifen.map.filters.v1";

function savedFilters(key: "types" | "times", allowed: string[], defaults: string[]) {
  try {
    const saved = JSON.parse(localStorage.getItem(FILTER_STORAGE_KEY) ?? "null")?.[key];
    if (Array.isArray(saved)) {
      const valid = saved.filter((value) => allowed.includes(value));
      if (valid.length) return new Set<string>(valid);
    }
  } catch { /* Storage is optional. */ }
  return new Set(defaults);
}

// ── UTIL: CRT glow text shadow ──────────────────────────────────────────────
const crtGlow = (color = G.bright, strength = 8) =>
  `0 0 ${strength}px ${color}, 0 0 ${strength * 2}px ${color}40`;

// ── UTIL: espaço livre acima da barra de navegação ───────────────────────────
// A BottomNav é posicionada em % da altura do app, então o espaço que ela ocupa
// varia com a tela. Não dá para usar % no padding-bottom do scroller porque,
// em CSS, % de padding resolve contra a LARGURA do elemento, não a altura.
// Por isso medimos a posição real da barra e devolvemos o valor em px, com uma
// folga para o último campo não encostar no topo da barra.
function useBottomNavSpace(extra = 16) {
  const [space, setSpace] = useState(0);
  useEffect(() => {
    const measure = () => {
      const nav = document.querySelector("[data-bottom-nav]");
      if (!nav) { setSpace(embedded ? extra : 0); return; }
      const navTop = nav.getBoundingClientRect().top;
      setSpace(Math.max(0, Math.ceil(window.innerHeight - navTop)) + extra);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [extra]);
  return space;
}

// ── COMPONENT: Scanline overlay ──────────────────────────────────────────────
function Scanlines({ className = "" }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none absolute inset-0 ${className}`}
      style={{
        backgroundImage: "repeating-linear-gradient(0deg,rgba(0,0,0,0.07) 0px,rgba(0,0,0,0.07) 1px,transparent 1px,transparent 3px)",
        zIndex: 50,
      }}
    />
  );
}

// ── COMPONENT: HUD corner brackets ──────────────────────────────────────────
function HudCorners({ color = G.bright, size = 14, thickness = 1.5 }: { color?: string; size?: number; thickness?: number }) {
  const s = `${size}px`;
  const corners = ["top-0 left-0","top-0 right-0","bottom-0 left-0","bottom-0 right-0"];
  return (
    <>
      {corners.map((pos, i) => (
        <div key={i} className={`absolute ${pos} pointer-events-none`} style={{ width: s, height: s, zIndex: 10 }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none">
            <path
              d={
                i === 0 ? `M ${size} ${thickness/2} L ${thickness/2} ${thickness/2} L ${thickness/2} ${size}` :
                i === 1 ? `M 0 ${thickness/2} L ${size - thickness/2} ${thickness/2} L ${size - thickness/2} ${size}` :
                i === 2 ? `M ${size} ${size - thickness/2} L ${thickness/2} ${size - thickness/2} L ${thickness/2} 0` :
                          `M 0 ${size - thickness/2} L ${size - thickness/2} ${size - thickness/2} L ${size - thickness/2} 0`
              }
              stroke={color}
              strokeWidth={thickness}
              strokeOpacity={0.8}
            />
          </svg>
        </div>
      ))}
    </>
  );
}

// ── COMPONENT: Chip ──────────────────────────────────────────────────────────
function Chip({
  label, active, color = G.bright, onToggle,
}: { label: string; active: boolean; color?: string; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-pressed={active}
      className="min-h-[32px] border px-2 py-0.5 text-[11px] uppercase tracking-wider transition-all duration-150"
      style={{
        fontFamily: "'JetBrains Mono', monospace",
        background:   active ? `${color}18` : "transparent",
        borderColor:  active ? color         : G.faint,
        color:        active ? color         : G.dim,
        boxShadow:    active ? `0 0 6px ${color}40` : "none",
        letterSpacing: "0.1em",
      }}
    >
      <span aria-hidden="true">{active ? "◆" : "◇"}</span> {label}
    </button>
  );
}

// ── COMPONENT: Risk bar ──────────────────────────────────────────────────────
// ── COMPONENT: Quick bar ─────────────────────────────────────────────────────
const BOTTOM_NAV_OFFSET = "8dvh";
const BOTTOM_NAV_HEIGHT = 52;

const QUICK = [
  { id: "heat", label: "HEAT",  Icon: Activity   },
  { id: "safe", label: "SAFE",  Icon: Shield     },
  { id: "luz",  label: "LUZ",   Icon: Lightbulb  },
  { id: "bus",  label: "BUS",   Icon: Bus        },
  { id: "flow", label: "FLUXO", Icon: Footprints, description: "Fluxo de pedestres" },
  { id: "routes", label: "ROTAS", Icon: Route, description: "Rotas a pé" },
] as const;

function QuickBar({
  active, onChange, children,
}: { active: Set<string>; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <div
      data-layers
      className="absolute left-1/2 z-20 grid w-[calc(100%-16px)] max-w-[360px] grid-cols-6 border"
      style={{
        bottom: embedded ? "14px" : `max(16%, calc(${BOTTOM_NAV_OFFSET} + ${BOTTOM_NAV_HEIGHT + 8}px))`,
        transform: "translateX(-50%)",
        background: "rgba(10,8,0,0.92)",
        borderColor: G.border,
        backdropFilter: "blur(8px)",
        fontFamily: "'JetBrains Mono', monospace",
        boxShadow: `0 0 20px rgba(255,203,0,0.08)`,
      }}
    >
      {children}
      {QUICK.map(q => {
        const on = active.has(q.id);
        const accent = q.id === "flow" ? "#44ffac" : q.id === "luz" ? "#c0b6ff" : G.bright;
        return (
          <button
            key={q.id}
            onClick={() => onChange(q.id)}
            aria-pressed={on}
            aria-label={"description" in q ? q.description : q.label}
            className="flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-1 transition-all duration-150 border-r last:border-r-0"
            style={{
              borderColor: G.border,
              background:   on ? `${accent}14` : "transparent",
              color:        on ? accent         : G.dim,
              boxShadow:    on ? `inset 0 0 12px ${accent}10` : "none",
            }}
          >
            <q.Icon size={embedded ? 18 : 13} style={{ filter: on ? `drop-shadow(0 0 4px ${accent})` : "none" }} />
            <span className="text-xs" style={{ fontSize: embedded ? 11 : 9, letterSpacing: embedded ? "0.05em" : "0.1em" }}>{q.label}</span>
            {on && <div className="w-full h-0.5" style={{ background: accent, boxShadow: `0 0 6px ${accent}66` }} />}
          </button>
        );
      })}
    </div>
  );
}

// ── COMPONENT: Bottom nav ────────────────────────────────────────────────────
const TABS = [
  { id: "mapa",    label: "MAPA",    Icon: MapPin    },
  { id: "pontos",  label: "PONTOS",  Icon: Shield    },
  { id: "stats",   label: "STATS",   Icon: BarChart3 },
] as const;

function BottomNav({
  active, onChange,
}: { active: string; onChange: (v: string) => void }) {
  // No mapa a barra é transparente para deixar o mapa aparecer por trás.
  // Nas telas de lista o conteúdo rola sob a barra, então ela precisa ser
  // opaca (mesma cor do fundo do app) senao os textos se sobrepõem.
  // A faixa extra abaixo dos botões (paddingBottom) leva o mesmo fundo, para
  // que o conteúdo da lista não reapareça no espaço entre os botões e a base.
  const opaque = active !== "mapa";
  const bg = opaque ? G.bg : "transparent";

  return (
    <div
      data-bottom-nav
      className="absolute left-0 right-0 z-30"
      style={{
        bottom: BOTTOM_NAV_OFFSET,
        background: bg,
        fontFamily: "'JetBrains Mono', monospace",
        height: BOTTOM_NAV_HEIGHT,
        paddingBottom: "12px",
        boxSizing: "border-box",
      }}
    >
      <div className="flex h-full">
      {TABS.map(tab => {
        const on = active === tab.id;
        return (
          <button
            key={tab.id}
            onClick={() => onChange(tab.id)}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 transition-all duration-150"
            style={{
              color: on ? G.bright : G.dim,
              background: bg,
              textShadow: on ? `0 0 6px ${G.glow}` : "none",
              margin: "0 3px",
              border: `1px solid ${on ? G.bright : G.mid}`,
              borderRadius: "2px",
              boxShadow: on
                ? `0 0 8px ${G.glow}, inset 0 0 10px rgba(255,203,0,0.12)`
                : `0 0 4px rgba(255,203,0,0.18)`,
            }}
          >
            <tab.Icon size={14} style={{ filter: on ? `drop-shadow(0 0 4px ${G.bright})` : "none" }} />
            <span style={{ fontSize: 9, letterSpacing: "0.12em" }}>{tab.label}</span>
          </button>
        );
      })}
      </div>
    </div>
  );
}

// ── COMPONENT: Safe Points view ─────────────────────────────────────────────
function SafePointsView({ 
  safePointsList, 
  blockedSafePoints, 
  toggleBlock,
  addCustomSafePoint,
  addCustomRiskArea,
  bottomSpace
}: any) {
  const [newPointName, setNewPointName] = useState("");
  const [newPointType, setNewPointType] = useState("delegacia");
  const [newPointLat, setNewPointLat] = useState(SP_CENTER[0].toString());
  const [newPointLng, setNewPointLng] = useState(SP_CENTER[1].toString());

  const [newRiskName, setNewRiskName] = useState("");
  const [newRiskLat, setNewRiskLat] = useState(SP_CENTER[0].toString());
  const [newRiskLng, setNewRiskLng] = useState(SP_CENTER[1].toString());

  const [limit, setLimit] = useState(15);
  const [origin, setOrigin] = useState<number[] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState(false);
  useEffect(() => {
    if (!embedded || !locating) return;
    const finish = (event?: Event) => {
      const position = (event as CustomEvent | undefined)?.detail;
      setOrigin(position ?? null);
      setLocationError(!position);
      setLocating(false);
    };
    window.addEventListener("saifen:position", finish);
    const timer = window.setTimeout(finish, 12000);
    sendToApp({ type: "locate" });
    return () => {
      window.removeEventListener("saifen:position", finish);
      window.clearTimeout(timer);
    };
  }, [locating]);
  const [pointStatus, setPointStatus] = useState("");
  const [riskStatus, setRiskStatus] = useState("");
  const locate = () => {
    setLocating(true);
    if (embedded) return;
    const unavailable = () => { setOrigin(null); setLocationError(true); setLocating(false); };
    if (!navigator.geolocation) return unavailable();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setOrigin([coords.latitude, coords.longitude]);
      setLocationError(false);
      setLocating(false);
    }, unavailable, { maximumAge: 0, timeout: 10000 });
  };
  const sorted = useMemo(() => {
    const [lat, lng] = origin ?? SP_CENTER;
    return safePointsList.map((point: { lat: number; lng: number }) => ({
      ...point, distance: getDistance(lat, lng, point.lat, point.lng)
    })).sort((a: { distance: number }, b: { distance: number }) => a.distance - b.distance);
  }, [origin, safePointsList]);

  const savePoint = (risk: boolean) => {
    const setStatus = risk ? setRiskStatus : setPointStatus;
    const point = risk ? parsePoint(newRiskName, newRiskLat, newRiskLng)
      : parsePoint(newPointName, newPointLat, newPointLng);
    if (!point) return setStatus("Informe nome e coordenadas válidas (lat ±90, lng ±180).");
    if (!risk && safePointsList.some((sp: { name: string }) =>
        sp.name.toLocaleLowerCase("pt-BR") === point.name.toLocaleLowerCase("pt-BR"))) {
      return setStatus("Já existe um ponto com esse nome.");
    }
    if (risk) {
      addCustomRiskArea(point);
      setNewRiskName("");
    } else {
      addCustomSafePoint({ ...point, type: newPointType });
      setNewPointName("");
    }
    setStatus("Adicionado nesta sessão.");
  };

  const kindIcon = (k: string) => {
    if (k === "del" || k === "delegacia")  return <Shield size={13} style={{ color: G.bright }} />;
    if (k === "urgencia" || k === "hosp" || k === "hospital") return <Cross size={13} style={{ color: G.blue }} />;
    if (k === "farm" || k === "farmacia") return <Pill size={13} style={{ color: G.mid }} />;
    return <ShoppingCart size={13} style={{ color: G.warn }} />;
  };
  const kindLabel = (k: string) => ({
    del: "DELEGACIA", delegacia: "DELEGACIA", 
    urgencia: "URGÊNCIA", hosp: "HOSPITAL", hospital: "HOSPITAL",
    farm: "FARMÁCIA", farmacia: "FARMÁCIA", 
    merc: "MERCADO", mercado: "MERCADO"
  }[k] ?? k);
  const kindColor = (k: string) => ({
    del: G.bright, delegacia: G.bright,
    urgencia: G.blue, hosp: G.blue, hospital: G.blue,
    farm: G.mid, farmacia: G.mid,
    merc: G.warn, mercado: G.warn
  }[k] ?? G.dim);

  return (
    <div data-phone-list="points" className="flex-1 flex flex-col overflow-y-auto" style={{ background: G.bg, paddingBottom: bottomSpace }}>
      <div className="px-4 py-3 border-b" style={{ borderColor: G.border }}>
        <div className="flex items-center gap-2">
          <Shield size={12} style={{ color: G.bright, filter: `drop-shadow(0 0 4px ${G.bright})` }} />
          <span className="text-xs tracking-widest" style={{ color: G.bright, fontFamily: "'JetBrains Mono',monospace", textShadow: "0 0 8px rgba(255,203,0,0.4)" }}>
            PONTOS DE APOIO
          </span>
        </div>
        <div className="text-xs mt-1" style={{ color: G.dim, fontFamily: "'JetBrains Mono',monospace" }}>
          {safePointsList.length - blockedSafePoints.size} LOCAIS ATIVOS · GEOSAMPA E PONTOS LOCAIS
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px]" style={{ color: G.mid }}>
          <span role="status">{locationError ? "GPS indisponível · " : ""}Distâncias {origin ? "da última posição" : "do centro de SP"}</span>
          <button className="min-h-[44px] shrink-0 underline" onClick={locate} disabled={locating}>
            {locating ? "Localizando…" : origin ? "Atualizar posição" : "Usar localização"}
          </button>
        </div>
      </div>

      <div className="flex flex-col divide-y" style={{ divideColor: G.border }}>
        {sorted.slice(0, limit).map((sp: any) => {
          const isBlocked = blockedSafePoints.has(sp.name);
          return (
            <div
              key={sp.name}
              className={`flex items-center gap-3 px-4 py-3 transition-colors ${isBlocked ? 'opacity-40' : ''}`}
              style={{ fontFamily: "'JetBrains Mono',monospace" }}
            >
              <div
                className="w-8 h-8 flex items-center justify-center border shrink-0"
                style={{ borderColor: `${kindColor(sp.type)}40`, background: `${kindColor(sp.type)}0c` }}
              >
                {kindIcon(sp.type)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold truncate" style={{ color: isBlocked ? G.dim : kindColor(sp.type), textDecoration: isBlocked ? 'line-through' : 'none' }}>
                  {sp.name}
                </div>
                <div className="text-xs mt-0.5" style={{ color: G.dim }}>
                  {kindLabel(sp.type)} · {sp.distance.toFixed(2)} KM · {sp.id ? sp.address || "ENDEREÇO NÃO INFORMADO" : "NESTA SESSÃO"}
                </div>
              </div>
              <button
                onClick={() => toggleBlock(sp.name)}
                className="text-xs px-2 py-1 border shrink-0 hover:bg-white/10 transition-colors"
                style={{ borderColor: isBlocked ? G.dim : G.warn, color: isBlocked ? G.dim : G.warn, fontSize: embedded ? 12 : 9 }}
              >
                {isBlocked ? "DESBLOQUEAR" : "BLOQUEAR"}
              </button>
            </div>
          );
        })}
      </div>

      {sorted.length > limit && <button type="button" className="min-h-[44px] shrink-0 text-xs" style={{ color: G.bright }}
        onClick={() => setLimit(n => n + 15)}>VER MAIS LOCAIS ({sorted.length - limit})</button>}

      {/* Forms */}
      <div className="p-4 border-t space-y-4" style={{ borderColor: G.border }}>
        <div>
          <div className="text-[10px] mb-2 font-bold" style={{ color: G.bright, fontFamily: "'JetBrains Mono',monospace" }}>+ ADICIONAR PONTO SEGURO</div>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input type="text" placeholder="Nome" value={newPointName} onChange={e => setNewPointName(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.bright }} />
            <select value={newPointType} onChange={e => setNewPointType(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.bright }}>
              <option value="delegacia">Delegacia</option>
              <option value="hospital">Hospital</option>
              <option value="farmacia">Farmácia</option>
              <option value="mercado">Mercado</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input type="text" placeholder="Lat" value={newPointLat} onChange={e => setNewPointLat(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.bright }} />
            <input type="text" placeholder="Lng" value={newPointLng} onChange={e => setNewPointLng(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.bright }} />
          </div>
          <button 
            onClick={() => savePoint(false)}
            className="w-full min-h-[44px] border py-1 text-[10px] font-bold hover:bg-white/10 transition-colors" style={{ borderColor: G.bright, color: G.bright }}>
            CADASTRAR PONTO SEGURO
          </button>
          <p role="status" className="text-xs mt-1" style={{ color: G.warn }}>{pointStatus}</p>
        </div>
        
        <div className="pt-4 border-t" style={{ borderColor: G.border }}>
          <div className="text-[10px] mb-2 font-bold" style={{ color: G.warn, fontFamily: "'JetBrains Mono',monospace" }}>+ ADICIONAR ÁREA DE RISCO</div>
          <div className="mb-2">
            <input type="text" placeholder="Descrição (ex: Rua escura)" value={newRiskName} onChange={e => setNewRiskName(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.warn }} />
          </div>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input type="text" placeholder="Lat" value={newRiskLat} onChange={e => setNewRiskLat(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.warn }} />
            <input type="text" placeholder="Lng" value={newRiskLng} onChange={e => setNewRiskLng(e.target.value)} className="bg-black/50 border px-2 py-1 text-[10px] w-full outline-none" style={{ borderColor: G.border, color: G.warn }} />
          </div>
          <button 
            onClick={() => savePoint(true)}
            className="w-full min-h-[44px] border py-1 text-[10px] font-bold hover:bg-white/10 transition-colors" style={{ borderColor: G.warn, color: G.warn }}>
            CADASTRAR ÁREA DE RISCO
          </button>
          <p role="status" className="text-xs mt-1" style={{ color: G.warn }}>{riskStatus}</p>
        </div>
      </div>

      {/* legend */}
      <div className="px-4 py-3 grid grid-cols-2 gap-2 border-t" style={{ borderColor: G.border }}>
        {[
          { color: G.bright, label: "DELEGACIA" },
          { color: G.blue,   label: "HOSPITAL" },
          { color: G.mid,    label: "FARMÁCIA" },
          { color: G.warn,   label: "MERCADO" },
        ].map(l => (
          <div key={l.label} className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full" style={{ background: l.color, boxShadow: `0 0 4px ${l.color}` }} />
            <span style={{ color: G.dim, fontFamily: "'JetBrains Mono',monospace", fontSize: 10 }}>{l.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── COMPONENT: Stats view (com filtros incorporados) ────────────────────────
type MapFilterProps = {
  activeTypes: Set<string>; setActiveTypes: (s: Set<string>) => void;
  activeTimes: Set<string>; setActiveTimes: (s: Set<string>) => void;
};

function MapFilterControls({ activeTypes, setActiveTypes, activeTimes, setActiveTimes }: MapFilterProps) {
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  const payload = { types: Array.from(activeTypes), times: Array.from(activeTimes) };
  const signature = JSON.stringify(payload);
  const toggle = (set: Set<string>, val: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(val)) next.delete(val); else next.add(val);
    if (next.size) setter(next);
  };

  return (
    <div className="px-4 py-3 border-b" style={{ borderColor: G.border }}>
      <div className="flex items-center gap-2 mb-3">
        <Filter size={11} style={{ color: G.bright }} />
        <span className="text-xs tracking-widest" style={{ color: G.bright, fontFamily: "'JetBrains Mono',monospace", textShadow: crtGlow() }}>
          FILTROS DE CAMADA
        </span>
      </div>

      {/* crime type */}
      <div className="mb-3">
        <div className="text-xs mb-2 flex items-center gap-1" style={{ color: G.dim, fontFamily: "'JetBrains Mono',monospace" }}>
          <AlertTriangle size={9} /> TIPO DE CRIME
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CRIME_TYPES.map(t => (
            <Chip key={t.id} label={t.label} color={G.danger}
              active={activeTypes.has(t.id)}
              onToggle={() => toggle(activeTypes, t.id, setActiveTypes)} />
          ))}
        </div>
      </div>

      {/* time */}
      <div className="mb-3">
        <div className="text-xs mb-2 flex items-center gap-1" style={{ color: G.dim, fontFamily: "'JetBrains Mono',monospace" }}>
          <Clock size={9} /> PERÍODO
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TIME_SLOTS.map(t => (
            <Chip key={t.id} label={t.label} color={G.warn}
              active={activeTimes.has(t.id)}
              onToggle={() => toggle(activeTimes, t.id, setActiveTimes)} />
          ))}
        </div>
      </div>

      {/* Persistência local das preferências */}
      <div className="mt-3 pt-4 border-t flex items-center justify-between gap-2" style={{ borderColor: G.border }}>
        <span role="status" className="text-[11px]" style={{ color: G.mid }}>
          {storageError ? "Falha ao salvar" : savedSignature === signature ? "Filtros salvos" : ""}
        </span>
        <button
          onClick={() => {
            try {
              localStorage.setItem(FILTER_STORAGE_KEY, signature);
              setSavedSignature(signature);
              setStorageError(false);
            } catch {
              setStorageError(true);
            }
          }}
          className="flex min-h-[44px] items-center gap-2 px-4 py-2 text-xs transition-all duration-150 hover:opacity-80"
          style={{
            background: G.bright,
            color: G.bg,
            fontFamily: "'JetBrains Mono', monospace",
            fontWeight: "bold",
            boxShadow: `0 0 10px ${G.bright}60`,
          }}
        >
          <AlertTriangle size={12} style={{ strokeWidth: 3 }} />
          SALVAR FILTROS
        </button>
      </div>
    </div>
  );
}

function StatsView({ bottomSpace, onQuestionnaire, ...filters }: MapFilterProps & {
  bottomSpace: number; onQuestionnaire: () => void;
}) {
  const [summary, setSummary] = useState<{
    total_incidents: number;
    source?: string;
    by_crime_type?: Record<string, number>;
    by_period?: Record<string, number>;
    date_range?: { min: string; max: string };
  } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    heatmapLoader.loadSummary().then((data) => {
      if (!Number.isSafeInteger(data?.total_incidents) || data.total_incidents < 0) throw new Error();
      if (active) setSummary(data);
    }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, []);
  const total = summary?.total_incidents;
  const crimeData = CRIME_TYPES.map(({ id }) => {
    const count = summary?.by_crime_type?.[id];
    return { type: id.toUpperCase(), count, pct: total && count ? count / total * 100 : 0 };
  });
  const periodData = TIME_SLOTS.map(({ id }) => summary?.by_period?.[id] ?? 0);
  const maxPeriod = Math.max(1, ...periodData);
  const displayDate = (value?: string) => value?.slice(0, 10).split("-").reverse().join("/") || "—";

  return (
    <div data-phone-list="stats" className="flex-1 flex flex-col overflow-y-auto" style={{ background: G.bg, paddingBottom: bottomSpace }}>
      <div className="px-4 py-3 border-b" style={{ borderColor: G.border, fontFamily: "'JetBrains Mono',monospace" }}>
        <div className="flex items-center gap-2">
          <BarChart3 size={12} style={{ color: G.bright }} />
          <span className="text-xs tracking-widest" style={{ color: G.bright, textShadow: crtGlow() }}>
            ESTATÍSTICAS · {summary ? "SSP-SP" : unavailable ? "SEM DADOS" : "CARREGANDO"}
          </span>
        </div>
        <div className="flex gap-4 mt-2 flex-wrap">
          <div>
            <div className="text-xs" style={{ color: G.dim }}>{summary?.source === "celulares" ? "BOs DE CELULARES" : "TOTAL DE BOs"}</div>
            <div className="text-xl font-bold" style={{ color: G.bright, textShadow: crtGlow() }}>{total?.toLocaleString("pt-BR") ?? "—"}</div>
          </div>
          <div>
            <div className="text-xs" style={{ color: G.dim }}>BASE COMPLETA</div>
            <div className="text-xs font-bold mt-1" style={{ color: G.warn }}>
              {displayDate(summary?.date_range?.min)} a {displayDate(summary?.date_range?.max)}
            </div>
          </div>
        </div>
      </div>

      {/* crime breakdown */}
      <div className="px-4 py-3 border-b" style={{ borderColor: G.border }}>
        <div className="text-xs mb-3" style={{ color: G.dim, fontFamily: "'JetBrains Mono',monospace" }}>
          POR TIPO DE CRIME
        </div>
        <div className="flex flex-col gap-2.5">
          {crimeData.map(d => (
            <div key={d.type} className="flex items-center gap-2" style={{ fontFamily: "'JetBrains Mono',monospace" }}>
              <span className="text-xs w-20 shrink-0" style={{ color: G.dim }}>{d.type}</span>
              <div className="flex-1 h-1.5" style={{ background: G.faint }}>
                <div
                  className="h-full"
                  style={{ width: `${d.pct}%`, background: G.danger, boxShadow: `0 0 6px ${G.danger}60`, transition: "width 1s" }}
                />
              </div>
              <span className="text-xs w-14 text-right" style={{ color: G.danger }}>{d.count?.toLocaleString("pt-BR") ?? "—"}</span>
            </div>
          ))}
        </div>
      </div>

      {/* period chart */}
      <div className="px-4 py-3 border-b" style={{ borderColor: G.border }}>
        <div className="text-xs mb-3" style={{ color: G.dim, fontFamily: "'JetBrains Mono',monospace" }}>
          BOs POR PERÍODO INFORMADO
        </div>
        <div className="flex items-end gap-0.5 h-16">
          {periodData.map((v, i) => {
            const h = (v / maxPeriod) * 100;
            const isNight = i >= 2;
            return (
              <div key={i} className="flex-1 flex flex-col items-center justify-end h-full">
                <div
                  className="w-full transition-all duration-500"
                  style={{
                    height: `${h}%`,
                    background: isNight ? G.danger : G.warn,
                    boxShadow: isNight ? `0 0 3px ${G.danger}` : "none",
                    opacity: 0.85,
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex justify-between mt-1">
          {TIME_SLOTS.map(({ id, label }, i) => (
            <span key={id} className="flex-1 text-center text-[10px]" style={{ color: G.mid }}>
              {label}<br />{summary?.by_period ? periodData[i].toLocaleString("pt-BR") : "—"}
            </span>
          ))}
        </div>
      </div>

      {embedded && (
        <button type="button" onClick={onQuestionnaire} className="mx-4 my-3 min-h-[44px] border text-xs"
          style={{ color: G.bright, borderColor: G.mid }}>
          QUESTIONÁRIO OPCIONAL
        </button>
      )}
      <MapFilterControls {...filters} />
    </div>
  );
}

// ── COMPONENT: Risk legend ───────────────────────────────────────────────────
// Mostra as faixas de risco com os cortes REAIS daquela fatia, para que a
// leitura do heatmap não dependa de adivinhação de cor.
function RiskLegend({ scale, crimeType, period, source, fallback, composite }: { fallback: boolean; composite: boolean; scale: any; crimeType: string; period: string; source: string }) {
  const [open, setOpen] = useState(!embedded);
  if (!scale) return (
    <div className="absolute left-2 top-2 z-20 border px-2.5 py-1.5 text-[10px]"
      style={{ color: G.bright, background: G.bg, borderColor: G.border }}>
      {source === "unavailable" || source === "real" ? "HEAT · SEM DADOS" : "HEAT · CARREGANDO"}
    </div>
  );

  const slice = [
    crimeType && crimeType !== "all" ? crimeType.toUpperCase() : null,
    period && period !== "all" ? period.toUpperCase() : null,
  ].filter(Boolean).join(" · ") || "TODOS";

  return (
    <div
      data-risk-legend
      className="absolute left-2 z-20 w-[186px] border"
      style={{
        background: "rgba(10,8,0,0.90)",
        borderColor: G.border,
        backdropFilter: "blur(6px)",
        fontFamily: "'JetBrains Mono', monospace",
        top: 8,
        boxShadow: "0 0 16px rgba(0,0,0,0.6)",
      }}
    >
      <button
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 border-b"
        style={{ borderColor: G.border }}
      >
        <span className="text-[9px] tracking-widest" style={{ color: G.bright }}>RISCO</span>
        <span className="text-[8px] break-words min-w-0" style={{ color: G.mid }}>{slice}</span>
        <span className="text-[8px] shrink-0" style={{ color: G.dim }}>{open ? "▾" : "▸"}</span>
      </button>

      {(fallback || composite) && <div className="px-2.5 pt-1 text-[9px]" style={{ color: G.warn }}>
        {fallback ? "Filtro indisponível · recorte ampliado" : "Máximo das fatias por posição"}
      </div>}
      {open && (
        <div className="p-2.5 flex flex-col gap-1.5">
          <span className="text-[10px]" style={{ color: G.mid }}>Incidência relativa de BOs</span>
          <div className="h-2 w-full flex overflow-hidden" style={{ border: `1px solid ${G.faint}` }}>
            {scale.bands.map((b: any) => (
              <div
                key={b.id}
                style={{ background: b.color, width: `${b.share * 100}%`, opacity: 0.9 }}
              />
            ))}
          </div>

          {scale.bands.map((b: any) => (
            <div key={b.id} className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 shrink-0"
                style={{ background: b.color, boxShadow: `0 0 4px ${b.color}` }}
              />
              <span className="text-[9px] flex-1" style={{ color: b.id === "baixo" ? G.dim : G.bright }}>
                {b.label}
              </span>
              <span className="text-[8px] tabular-nums" style={{ color: G.dim }}>
                {b.from.toFixed(3)}–{b.to.toFixed(3)}
              </span>
            </div>
          ))}

          <div className="pt-1.5 mt-0.5 border-t flex items-center justify-between" style={{ borderColor: G.faint }}>
            <span className="text-[8px]" style={{ color: G.dim }}>
              {scale.stats.count.toLocaleString("pt-BR")} AMOSTRAS
            </span>
            <span className="text-[8px]" style={{ color: G.mid }}>
              SSP-SP · p50 {scale.stats.p50.toFixed(3)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── COMPONENT: Map view ──────────────────────────────────────────────────────

const SAO_PAULO_CLOCK = new Intl.DateTimeFormat("pt-BR", {
  timeStyle: "medium", timeZone: "America/Sao_Paulo",
});

function MapStatus({ onFilters, map }: { onFilters: () => void; map: CrimeMap | null }) {
  const [time, setTime] = useState(() => new Date());
  const [region, setRegion] = useState("São Paulo");
  useEffect(() => {
    const clock = window.setInterval(() => setTime(new Date()), 1000);
    const updateRegion = (event: Event) => {
      const name = (event as CustomEvent<{ region?: string }>).detail?.region;
      if (name) setRegion(name);
    };
    document.addEventListener("map:moved", updateRegion);
    return () => {
      window.clearInterval(clock);
      document.removeEventListener("map:moved", updateRegion);
    };
  }, []);

  return (
    <header className="flex items-center gap-2 border-b px-3" style={{ background: G.bg, borderColor: G.border }}>
      <span className="flex shrink-0 items-center gap-1 text-xs tracking-wider" style={{ color: G.bright, textShadow: crtGlow() }}>
        <Eye size={12} aria-hidden="true" /> VIGIL_OS
      </span>
      <label className="district-picker flex min-w-0 flex-1 items-center gap-1 border px-1.5 py-0.5 text-xs uppercase" style={{ color: G.mid, borderColor: G.border }}>
        <Navigation size={10} className="shrink-0" aria-hidden="true" /> <span className="truncate">{region}</span> ▾
        <select aria-label="Ir para distrito" value="" onChange={event => map?.showDistrict(event.target.value)}>
          <option value="" disabled>Ir para distrito</option>
          <option value="all">Todo o município</option>
          {neighborhoods.map(({ name }) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <time className="shrink-0 text-[10px] tabular-nums" dateTime={time.toISOString()} style={{ color: G.mid }}>
        {SAO_PAULO_CLOCK.format(time)}
      </time>
      <button type="button" aria-haspopup="dialog" onClick={onFilters}
        className="flex min-h-[44px] shrink-0 items-center gap-1 px-1 text-xs" style={{ color: G.bright }}>
        <Filter size={11} aria-hidden="true" /> FILTROS
      </button>
    </header>
  );
}

function MapView({
  activeLayers, setActiveLayers, zone,
  blockedSafePoints, customSafePoints, customRiskAreas, filters
}: {
  activeLayers: Set<string>; setActiveLayers: (v: Set<string>) => void;
  zone: ReturnType<typeof useMapZone>;
  blockedSafePoints: Set<string>; customSafePoints: any[]; customRiskAreas: any[];
  filters: MapFilterProps;
}) {
  // Faixas de risco da fatia carregada, publicadas pelo CrimeMap.
  const [scale, setScale] = useState<any>(null);
  const [slice, setSlice] = useState({ crimeType: "all", period: "all", source: "loading", fallback: false, composite: false });
  const filterSheet = useRef<HTMLDialogElement>(null);
  const position = useMapPosition();
  const [map, setMap] = useState<CrimeMap | null>(null);
  const [notices, setNotices] = useState<Notices>({});
  const onNotice = useCallback((id: string, value: Notices[keyof Notices]) => {
    setNotices(previous => ({ ...previous, [id]: value }));
  }, []);
  function toggleLayer(id: string) {
    const next = new Set(activeLayers);
    if (next.has(id)) next.delete(id);
    else {
      // A single temperature scale keeps the three palettes legible.
      const surfaces = ["heat", "luz", "flow"];
      if (surfaces.includes(id)) surfaces.forEach(layer => next.delete(layer));
      next.add(id);
    }
    setActiveLayers(next);
  }

  useEffect(() => {
    const onLoaded = (e: any) => {
      setScale(e.detail?.scale ?? null);
      setSlice({ fallback: !!e.detail?.fallback, composite: !!e.detail?.composite, crimeType: e.detail?.crimeType ?? "all", period: e.detail?.period ?? "all", source: e.detail?.source ?? "loading" });
    };
    document.addEventListener("heatmap:loaded", onLoaded as EventListener);
    return () => document.removeEventListener("heatmap:loaded", onLoaded as EventListener);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-heatmap-source={slice.source}>
      <MapStatus map={map} onFilters={() => filterSheet.current?.showModal()} />
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <RealMap
          position={position.fix}
          onReady={setMap}
          onNotice={onNotice}
          activeTypes={filters.activeTypes}
          activeLayers={activeLayers}
          activeTimes={filters.activeTimes}
          blockedSafePoints={blockedSafePoints}
          customSafePoints={customSafePoints}
          customRiskAreas={customRiskAreas}
        />
        {embedded && <MapLocation position={position} zone={zone} />}
        <Scanlines />
        <HudCorners size={18} />
        {activeLayers.has("heat") && <RiskLegend scale={scale} {...slice} />}
        <button className="city-overview" aria-label="Ver município de São Paulo" onClick={() => map?.showCity()}>SP</button>
        <QuickBar active={activeLayers} onChange={toggleLayer}>
          <MapDetails notices={notices} map={map} fix={position.fix} />
        </QuickBar>
      </div>
      <dialog ref={filterSheet} aria-label="Filtros do mapa"
        className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[75dvh] w-full max-w-[430px] overflow-y-auto border backdrop:bg-black/60"
        style={{ background: G.panel, color: G.bright, borderColor: G.border }}>
        <form method="dialog" className="flex justify-end border-b px-4" style={{ borderColor: G.border }}>
          <button className="flex min-h-[44px] items-center gap-1 text-xs"><X size={12} aria-hidden="true" /> FECHAR</button>
        </form>
        <MapFilterControls {...filters} />
      </dialog>
    </div>
  );
}

// ── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const zone = useMapZone();
  const [showQuestionnaire, setShowQuestionnaire] = useState(!embedded);
  const [tab,          setTab]          = useState<"mapa" | "pontos" | "stats">("mapa");

  useEffect(() => {
    if (!embedded) return;
    const changeTab = (event: Event) => {
      const next = (event as CustomEvent).detail;
      if (next === "mapa" || next === "pontos" || next === "stats") setTab(next);
    };
    window.addEventListener("saifen:tab", changeTab);
    sendToApp({ type: "ready" });
    return () => window.removeEventListener("saifen:tab", changeTab);
  }, []);

  // Espaço a reservar no fim das listas para a barra flutuante não cobrir
  // o último campo / botão de ação.
  const bottomSpace = useBottomNavSpace();

  // User-managed state
  const [blockedSafePoints, setBlockedSafePoints] = useState<Set<string>>(new Set());
  const [customSafePoints, setCustomSafePoints] = useState<any[]>([]);
  const [customRiskAreas, setCustomRiskAreas] = useState<any[]>([]);

  const toggleBlock = (name: string) => {
    setBlockedSafePoints(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const addCustomSafePoint = (sp: any) => setCustomSafePoints(p => [...p, sp]);
  const addCustomRiskArea = (ra: any) => setCustomRiskAreas(p => [...p, ra]);

  const combinedSafePoints = useMemo(() => [...supportPoints, ...customSafePoints], [customSafePoints]);

  // Filter states
  const [activeTypes,  setActiveTypes]  = useState(() => savedFilters("types", CRIME_TYPES.map(t => t.id), CRIME_TYPES.map(t => t.id)));
  const [activeLayers, setActiveLayers] = useState(() => new Set<string>(embedded ? ["heat"] : []));
  const [activeTimes,  setActiveTimes]  = useState(() => savedFilters("times", TIME_SLOTS.map(t => t.id), TIME_SLOTS.map(t => t.id)));
  const filters = { activeTypes, setActiveTypes, activeTimes, setActiveTimes };

  return (
    <>
      <style>{`
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.15} }
        * { box-sizing: border-box; }
        body { background: #0a0800; overflow: hidden; }
        ::-webkit-scrollbar { width: 2px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: ${G.faint}; }
      `}</style>

      <div
        data-embedded={embedded || undefined}
        className="size-full flex flex-col overflow-hidden relative"
        style={{ background: G.bg, fontFamily: "'JetBrains Mono', monospace", maxWidth: embedded ? "100%" : "430px", margin: "0 auto" }}
      >
        {/* main content */}
        {tab === "mapa" && (
          <MapView
            zone={zone}
            activeLayers={activeLayers}
            setActiveLayers={setActiveLayers}
            blockedSafePoints={blockedSafePoints}
            customSafePoints={customSafePoints}
            customRiskAreas={customRiskAreas}
            filters={filters}
          />
        )}
        {tab === "pontos" && <SafePointsView 
          safePointsList={combinedSafePoints} 
          blockedSafePoints={blockedSafePoints} 
          toggleBlock={toggleBlock}
          addCustomSafePoint={addCustomSafePoint}
          addCustomRiskArea={addCustomRiskArea}
          bottomSpace={bottomSpace}
        />}
        {tab === "stats" && (
          <StatsView {...filters} bottomSpace={bottomSpace} onQuestionnaire={() => setShowQuestionnaire(true)} />
        )}

        {!embedded && <BottomNav active={tab} onChange={v => setTab(v as typeof tab)} />}
        
        {showQuestionnaire && (
          <div hidden={embedded && tab !== "stats"}>
            <Questionnaire onComplete={() => setShowQuestionnaire(false)} />
          </div>
        )}
      </div>
    </>
  );
}
