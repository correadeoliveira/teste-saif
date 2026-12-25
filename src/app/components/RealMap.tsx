import { useEffect, useRef } from "react";
import type { Place, SupportPoint } from "../support";
import { type MapFix } from "../nativeMap";
import { CrimeMap } from "../../map/CrimeMap.js";

interface RealMapProps {
  position?: MapFix | null;
  onReady: (map: CrimeMap) => void;
  onNotice: (id: string, value: any) => void;
  activeTypes: Set<string>;
  activeLayers: Set<string>;
  activeTimes: Set<string>;
  blockedSafePoints: Set<string>;
  customSafePoints: SupportPoint[];
  customRiskAreas: Place[];
}

export function RealMap({ 
  activeTypes, activeLayers, activeTimes, position, onReady, onNotice,
  blockedSafePoints, customSafePoints, customRiskAreas
}: RealMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const crimeMapRef = useRef<CrimeMap | null>(null);
  const period = activeTimes.size === 1 ? Array.from(activeTimes)[0] : "all";

  useEffect(() => {
    if (mapContainerRef.current && !crimeMapRef.current) {
      crimeMapRef.current = new CrimeMap(onNotice);
      crimeMapRef.current.init();
      onReady(crimeMapRef.current);
    }

    return () => {
      if (crimeMapRef.current?.map) {
        crimeMapRef.current.destroy();
        crimeMapRef.current = null;
      }
    };
  }, [onReady, onNotice]);

  useEffect(() => {
    // The support legend changes the usable map height even without a window resize.
    const observer = new ResizeObserver(() => crimeMapRef.current?.getMap()?.invalidateSize({ animate: false }));
    observer.observe(mapContainerRef.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => { crimeMapRef.current?.showPosition(position); }, [position]);

  useEffect(() => {
    crimeMapRef.current?.applyFilters({ types: Array.from(activeTypes), periods: Array.from(activeTimes), period });
  }, [activeTypes, activeTimes, period]);

  useEffect(() => {
    const map = crimeMapRef.current;
    if (!map) return;
    map.map.getContainer().classList.toggle("has-map-details", ["safe", "bus", "routes"].some(id => activeLayers.has(id)));
    map.showHeatmap(activeLayers.has("heat"));
    map.markerManager.showSafePoints(activeLayers.has("safe"));
    map.markerManager.showTransport(activeLayers.has("bus") && !activeLayers.has("routes"));
    if (activeLayers.has("luz")) map.lightingLayer.show();
    else map.lightingLayer.hide();
    if (activeLayers.has("flow")) map.flowLayer.show();
    else map.flowLayer.hide();
    if (activeLayers.has("routes")) map.routeManager.show();
    else map.routeManager.hide();
  }, [activeLayers]);

  useEffect(() => {
    crimeMapRef.current?.updateCustomPoints(blockedSafePoints, customSafePoints, customRiskAreas);
  }, [blockedSafePoints, customSafePoints, customRiskAreas]);

  return (
    <div 
      id="map" 
      ref={mapContainerRef} 
      className="absolute inset-0 w-full h-full z-0" 
      aria-label="Mapa interativo de São Paulo"
    />
  );
}
