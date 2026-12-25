import { useState } from "react";
import { RotateCcw } from "lucide-react";

const CRIMES = { furto: "Furto", roubo: "Roubo", outros: "Outros" };
const TIMES = { manha: "Manhã", tarde: "Tarde", noite: "Noite", madrugada: "Madrugada" };
const KEY = "saifen.map.filters.v1";

function initialFilters(key: "types" | "times", labels: Record<string, string>) {
  const all = Object.keys(labels);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null")?.[key];
    const valid = all.filter(id => Array.isArray(saved) && saved.includes(id));
    if (valid.length) return new Set(valid);
  } catch { /* Storage is optional. */ }
  return new Set(all);
}

export function useMapFilters() {
  const [activeTypes, setActiveTypes] = useState(() => initialFilters("types", CRIMES));
  const [activeTimes, setActiveTimes] = useState(() => initialFilters("times", TIMES));
  return { activeTypes, setActiveTypes, activeTimes, setActiveTimes };
}
export type MapFilterProps = ReturnType<typeof useMapFilters>;

export function sliceLabel(type: string, period: string) {
  function format(value: string, labels: Record<string, string>) {
    return value === "all" ? "" : value.split("+").map(id => labels[id] ?? id).join(" + ");
  }
  return [format(type, CRIMES), format(period, TIMES)].filter(Boolean).join(" · ") || "Todos";
}

export function MapFilterControls({ activeTypes, setActiveTypes, activeTimes, setActiveTimes }: MapFilterProps) {
  const [saved, setSaved] = useState("");
  const [error, setError] = useState(false);
  const signature = JSON.stringify({ types: [...activeTypes], times: [...activeTimes] });
  function save() {
    try {
      localStorage.setItem(KEY, signature);
      setSaved(signature);
      setError(false);
    } catch {
      setError(true);
    }
  }
  function group(title: string, labels: Record<string, string>, selected: Set<string>, update: (v: Set<string>) => void) {
    return <fieldset>
      <legend>{title}</legend>
      <div>
        {Object.entries(labels).map(([key, label]) => {
          const on = selected.has(key);
          return <button key={key} type="button" aria-label={label} aria-pressed={on} disabled={on && selected.size === 1}
            onClick={() => {
              const next = new Set(selected);
              if (on) next.delete(key); else next.add(key);
              update(next);
            }}>
            <span aria-hidden>{on ? "◆" : "◇"}</span> {label}
          </button>;
        })}
      </div>
    </fieldset>;
  }
  return <div className="map-filters">
    {group("Tipo de ocorrência", CRIMES, activeTypes, setActiveTypes)}
    {group("Período do dia", TIMES, activeTimes, setActiveTimes)}
    <p>O mapa muda na hora. Salve para manter os filtros neste aparelho.</p>
    <div className="filter-actions">
      <button type="button" onClick={() => {
        setActiveTypes(new Set(Object.keys(CRIMES)));
        setActiveTimes(new Set(Object.keys(TIMES)));
      }}><RotateCcw size={16} /> Redefinir</button>
      <button type="button" className="primary-action" aria-label="Salvar filtros" onClick={save}>Salvar filtros</button>
    </div>
    <span role="status">{error ? "Não foi possível salvar neste aparelho." : saved === signature ? "Filtros salvos" : ""}</span>
  </div>;
}
