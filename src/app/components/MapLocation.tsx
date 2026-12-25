import { useEffect, useState } from "react";
import { LocateFixed, LoaderCircle } from "lucide-react";
import { embedded, sendToApp, type MapFix } from "../nativeMap";

const levels: Record<string, string> = {
  low: "Baixa", medium: "Média", high: "Alta", critical: "Crítica",
};

export function useMapPosition() {
  const [fix, setFix] = useState<MapFix | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    function receive(event: Event) {
      const value = (event as CustomEvent<MapFix | null>).detail;
      if (!value || !Number.isFinite(value.lat) || !Number.isFinite(value.lng)
          || !Number.isFinite(value.at) || Math.abs(value.lat) > 90 || Math.abs(value.lng) > 180
          || Date.now() - value.at > 60000) {
        setFix(null);
        setError(waiting);
      } else {
        setFix(value);
        setError(false);
      }
      setWaiting(false);
    }
    window.addEventListener("saifen:fix", receive);
    return () => window.removeEventListener("saifen:fix", receive);
  }, [waiting]);
  useEffect(() => {
    if (!fix) return;
    const expiry = window.setTimeout(() => setFix(null), Math.max(0, fix.at + 60000 - Date.now()));
    return () => window.clearTimeout(expiry);
  }, [fix]);
  useEffect(() => {
    if (!waiting) return;
    const timeout = window.setTimeout(() => { setWaiting(false); setError(true); }, 12000);
    let active = true;
    const receive = (detail: MapFix | null) => {
      if (active) window.dispatchEvent(new CustomEvent("saifen:fix", { detail }));
    };
    if (embedded) sendToApp({ type: "mapPosition" });
    else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        ({ coords, timestamp }) => receive({
          lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: timestamp, center: true,
        }),
        () => receive(null),
        { timeout: 10000, maximumAge: 30000 },
      );
    } else receive(null);
    return () => { active = false; window.clearTimeout(timeout); };
  }, [waiting]);
  return { fix, error, waiting, locate: () => { setWaiting(true); setError(false); } };
}

// Keep listening across tabs. The host can publish a zone before the map remounts.
export function useMapZone() {
  const [zone, setZone] = useState({ level: "unknown", mode: "off" });
  useEffect(() => {
    if (!embedded) return;
    const receive = (e: Event) => setZone((e as CustomEvent).detail);
    window.addEventListener("saifen:zone", receive);
    return () => window.removeEventListener("saifen:zone", receive);
  }, []);
  return zone;
}

export function MapLocation({ position, zone }: {
  position: ReturnType<typeof useMapPosition>; zone: ReturnType<typeof useMapZone>;
}) {
  return (
    <div className="map-location">
      <button type="button" aria-label="Centralizar na minha posição" title="Centralizar na minha posição" aria-busy={position.waiting}
        disabled={position.waiting} onClick={position.locate} data-active={!!position.fix}>
        {position.waiting ? <LoaderCircle size={19} className="animate-spin" /> : <LocateFixed size={19} />}
      </button>
      {(position.waiting || position.error || zone.mode !== "off") && <span role="status">
        {position.waiting ? "Localizando…" : position.error ? "Verifique a permissão de localização" :
          zone.mode === "off" ? "GPS inativo" : levels[zone.level] ? `Zona · ${levels[zone.level]}` : "Zona sem dados"}
        {zone.mode === "sem permissão" && <small>Alertas desativados</small>}
      </span>}
    </div>
  );
}
