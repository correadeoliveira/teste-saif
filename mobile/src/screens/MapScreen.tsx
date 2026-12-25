import React, { useEffect, useMemo, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import MapView, { Heatmap, PROVIDER_DEFAULT } from "react-native-maps";

import { colors } from "../theme/colors";
import { loadHeatmap, type HeatmapPayload } from "../services/heatmap";
import { getMonitorMode, subscribeMonitorMode, type MonitorMode } from "../services/zoneMonitor";
import { subscribeZone } from "../services/zoneEngine";
import { ZONE_LABEL, type ZoneSnapshot } from "../services/zone";

const modes: Record<MonitorMode, string> = {
    off: "desligados", background: "em segundo plano", foreground: "com o app aberto", "sem permissão": "sem permissão",
};

const SP_CENTER = { latitude: -23.5505, longitude: -46.6333 };
// The default Apple Maps provider has no native Heatmap view.
const supportsNativeHeatmap = Platform.OS === "android";

export function MapScreen() {
    const [heat, setHeat] = useState<HeatmapPayload | null>(null);
    const [zone, setZone] = useState<ZoneSnapshot | null>(null);
    const [monitor, setMonitor] = useState<MonitorMode>(getMonitorMode());
    const heatPoints = useMemo(() => supportsNativeHeatmap
        ? heat?.points.map(([latitude, longitude, weight]) => ({ latitude, longitude, weight }))
        : undefined, [heat]);

    useEffect(() => {
        let mounted = true;
        void loadHeatmap("all").then((result) => { if (mounted) setHeat(result); });
        const offZone = subscribeZone(setZone);
        const offMode = subscribeMonitorMode(setMonitor);
        return () => {
            mounted = false;
            offZone();
            offMode();
        };
    }, []);

    const currentZone = monitor === "off" ? null : zone;
    const level = currentZone?.level ?? "unknown";
    const zoneColor = level === "unknown" ? colors.textDim : colors.threat[level];

    return (
        <View style={styles.root}>
            <MapView
                style={styles.map}
                userInterfaceStyle="dark"
                provider={PROVIDER_DEFAULT}
                initialRegion={{
                    ...SP_CENTER,
                    latitudeDelta: 0.06,
                    longitudeDelta: 0.06,
                }}
                showsUserLocation
                customMapStyle={DARK_MAP_STYLE}
            >
                {heatPoints && heatPoints.length > 0 && (
                    <Heatmap
                        points={heatPoints}
                        radius={40}
                        opacity={0.85}
                        gradient={{
                            colors: [
                                "rgba(255,195,75,0)",
                                "rgba(255,195,75,0.35)",
                                "rgba(255,147,77,0.75)",
                                "rgba(255,119,119,0.95)",
                            ],
                            startPoints: [0.0, 0.25, 0.6, 0.95],
                            colorMapSize: 256,
                        }}
                    />
                )}
            </MapView>

            <View style={styles.hud}>
                <Text accessibilityRole="alert" style={styles.hudTitle}>O mapa de risco não abriu</Text>
                <Text style={styles.hudLine}>
                    {supportsNativeHeatmap ? "Heatmap" : "Base da zona"}: {heat?.source === "unavailable" ? "sem dados" : heat?.source === "cache" ? `cache (${heat.origin})` : heat?.source ?? "…"} · {heat?.count ?? 0} pts
                </Text>
                <Text style={styles.hudLine}>
                    GPS: {currentZone ? `${currentZone.lat.toFixed(4)} | ${currentZone.lng.toFixed(4)}` : "indisponível"}
                </Text>
                <Text style={[styles.hudLine, { color: zoneColor }]}>
                    Zona: {ZONE_LABEL[level]}{currentZone?.source === "hotspots" ? " (cache)" : ""} · alertas {modes[monitor]}
                </Text>
            </View>
        </View>
    );
}

const DARK_MAP_STYLE = [
    { elementType: "geometry", stylers: [{ color: colors.bgSoft }] },
    { elementType: "labels.text.stroke", stylers: [{ color: colors.bg }] },
    { elementType: "labels.text.fill",   stylers: [{ color: colors.textDim }] },
    { featureType: "road",   stylers: [{ color: colors.line }] },
    { featureType: "water",  stylers: [{ color: "#091218" }] },
    { featureType: "poi",    stylers: [{ visibility: "off" }] },
    { featureType: "transit",stylers: [{ visibility: "off" }] },
];

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    map: { flex: 1 },
    hud: { paddingHorizontal: 16, paddingTop: 12, gap: 4 },
    hudTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: "600" },
    hudLine: { color: colors.textDim, fontSize: 14, fontVariant: ["tabular-nums"] },
});
