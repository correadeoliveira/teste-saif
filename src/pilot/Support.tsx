import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Search, X } from "lucide-react";
import { categories, displayDate, displayName, type SupportPoint } from "../app/support";
import { CITY_BOUNDS, districtAt, neighborhoods, SP_CENTER, supportDate, supportPoints } from "../map/city.js";
import { groupSupportPoints } from "../map/supportGroups.js";
import "./support.css";

type Category = "all" | "delegacia" | "urgencia";
type Props = { category: Category; onCategory: (value: Category) => void };
type Site = SupportPoint & { district: string; search: string };
const [police, health] = categories;
const kinds = { delegacia: police, urgencia: health };
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const sites: Site[] = supportPoints.map((point: SupportPoint) => {
  const district = districtAt(point.lat, point.lng) ?? "";
  return { ...point, district, search: normalize([district, point.name, point.address].join(" ")) };
}).sort((a: Site, b: Site) => a.district.localeCompare(b.district, "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));

// Local equirectangular projection for the city. Draw the simplified boundaries
// once and transform the layer, keeping the controls in CSS pixels.
const longitudeScale = Math.cos(SP_CENTER[0] * Math.PI / 180);
const xy = ([lat, lng]: number[]) => [(lng - SP_CENTER[1]) * longitudeScale, SP_CENTER[0] - lat];
const districts = neighborhoods.map(({ name, ring }) => {
  const points = ring.map(xy);
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  return {
    name, polygon: points.map(([x, y]) => x.toFixed(5) + "," + y.toFixed(5)).join(" "),
    bounds: [[Math.min(...xs), Math.max(...ys)], [Math.max(...xs), Math.min(...ys)]],
  };
});
const city = CITY_BOUNDS.map(xy);

function frame(district: string, width: number, height: number) {
  const [[left, bottom], [right, top]] = districts.find(d => d.name === district)?.bounds ?? city;
  const scale = Math.max(1, Math.min((width - 56) / (right - left), (height - 56) / (bottom - top)));
  const dx = (width - (left + right) * scale) / 2;
  const dy = (height - (top + bottom) * scale) / 2;
  return {
    transform: `translate(${dx} ${dy}) scale(${scale})`,
    project({ lat, lng }: Pick<SupportPoint, "lat" | "lng">) {
      const [x, y] = xy([lat, lng]);
      return { x: dx + x * scale, y: dy + y * scale };
    },
  };
}

function Addresses({ points }: { points: Site[] }) {
  const [limit, setLimit] = useState(6);
  if (!points.length) return <p className="ps-empty">Nenhum cadastro encontrado. Tente outro distrito ou ajuste os filtros.</p>;
  return <>
    <ul aria-label="Endereços">
      {points.slice(0, limit).map(point => {
        const kind = point.type === "urgencia" ? health : police;
        return <li key={point.id} data-kind={point.type}>
          <span className="ps-symbol"><kind.icon size={19} aria-hidden /></span>
          <div>
            <small>{kind.label} · {displayName(point.district) || "Distrito não identificado"}</small>
            <strong>{displayName(point.name)}</strong>
            {point.address ? displayName(point.address) : "Endereço não informado"}
          </div>
        </li>;
      })}
    </ul>
    {limit < points.length && <button type="button" className="ps-more" onClick={() => setLimit(limit + 10)}>
      Mostrar mais ({points.length - limit} restantes)
    </button>}
  </>;
}

export default function Support({ category, onCategory }: Props) {
  const [district, setDistrict] = useState("");
  const [query, setQuery] = useState("");
  const [pin, setPin] = useState("");
  const [size, setSize] = useState({ width: 320, height: 340 });
  const canvas = useRef<SVGSVGElement>(null);
  const results = useRef<HTMLHeadingElement>(null);
  const previousPin = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { setPin(""); }, [category, district, query, size]);

  const filtered = useMemo(() => {
    const terms = normalize(query).split(/\s+/);
    return sites.filter(point => (category === "all" || point.type === category)
      && (!district || point.district === district) && terms.every(term => point.search.includes(term)));
  }, [category, district, query]);
  const view = useMemo(() => frame(district, size.width, size.height), [district, size]);
  const groups = useMemo(() => groupSupportPoints(filtered, view.project, 46), [filtered, view]);
  const selected = groups.find(group => group.points[0].id === pin);
  const shown: Site[] = selected?.points ?? filtered;
  const place = district ? displayName(district) : "São Paulo";

  return <section className="pilot-support" aria-label="Pontos de apoio">
    <div className="ps-top">
      <h2>Pontos de apoio</h2>
      <div role="group" aria-label="Filtrar pontos de apoio">
        <button type="button" aria-pressed={category === "all"} onClick={() => onCategory("all")}>Todos</button>
        {(["delegacia", "urgencia"] as const).map(key => {
          const { name, icon: Icon } = kinds[key];
          return <button key={key} type="button" data-kind={key} aria-pressed={category === key}
            onClick={() => onCategory(key)}><Icon size={17} aria-hidden />{name}</button>;
        })}
      </div>
    </div>
    <div className="ps-fields">
      <label>
        <select aria-label="Distrito" value={district} onChange={event => setDistrict(event.target.value)}>
          <option value="">Todos os distritos</option>
          {districts.map(d => <option key={d.name} value={d.name}>{displayName(d.name)}</option>)}
        </select>
        <ChevronDown size={18} aria-hidden />
      </label>
      <label>
        <Search size={17} aria-hidden />
        <input type="search" aria-label="Buscar ponto de apoio" placeholder="Distrito, nome ou rua"
          autoComplete="off" spellCheck={false} maxLength={80} value={query} onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    <div className="ps-body">
      <div className="ps-visual">
        <div className="ps-map">
          <svg ref={canvas} role="group"
            aria-label={`Mapa de apoio · ${place} · ${filtered.length} ${filtered.length === 1 ? "local" : "locais"}`}>
            <g transform={view.transform} aria-hidden="true">
              {districts.map(d => <polygon key={d.name} points={d.polygon} vectorEffect="non-scaling-stroke"
                data-area={district === d.name ? "active" : district ? "neighbor" : "city"} />)}
            </g>
            {groups.map(group => {
              const key = group.points[0].id;
              const total = group.points.length;
              const { x, y } = view.project(group.center);
              const types = [police, health].filter(item => group.points.some((p: Site) => item.types.includes(p.type)));
              const label = total === 1 ? `${types[0].label} · ${displayName(group.points[0].name)}`
                : `${total} pontos · ${types.map(kind => kind.name).join(" e ")} · Perto de ${displayName(group.points[0].name)}`;
              return <foreignObject key={key} x={x - 22} y={y - 22} width="44" height="44">
                <button className="ps-pin" type="button" title={label} aria-label={label} aria-pressed={selected === group}
                  onClick={event => {
                    previousPin.current = event.currentTarget;
                    setPin(selected === group ? "" : key);
                    results.current?.focus();
                  }}>
                  <span>{types.map(item => <item.icon key={item.label} data-kind={item.types[0]}
                    size={types.length === 2 ? 15 : 18} aria-hidden />)}</span>
                  {total > 1 && <b>{total}</b>}
                </button>
              </foreignObject>;
            })}
          </svg>
          <span className="ps-north" aria-hidden="true"><ArrowUp size={18} />N</span>
        </div>
        <p className="ps-help">{groups.length ? "Selecione um símbolo para ver endereços. Os números indicam locais agrupados." : "Sem pontos neste recorte."}</p>
        <p className="ps-source">Prefeitura de São Paulo · GeoSampa · Consulta em <time dateTime={supportDate}>{displayDate(supportDate)}</time>.
          {" "}Limites simplificados e pontos agrupados. CC BY-SA 4.0 · creativecommons.org/licenses/by-sa/4.0/</p>
      </div>
      <div className="ps-directory">
        <div className="ps-count">
          <h3 tabIndex={-1} ref={results}><span role="status">{shown.length} {shown.length === 1 ? "ponto" : "pontos"} · {selected ? "Seleção" : place}</span></h3>
          {selected && <button type="button" aria-label="Fechar seleção" onClick={() => {
            setPin("");
            previousPin.current?.focus();
          }}><X size={19} aria-hidden /></button>}
        </div>
        <p>Horários e atendimento não confirmados. O mapa não aciona socorro.</p>
        <Addresses key={JSON.stringify([district, category, query, pin])} points={shown} />
      </div>
    </div>
  </section>;
}
