// Amber frames the map and navigation. Green phosphor is reserved for the sensor terminal.
export const colors = {
    bg: "#0A0800",
    bgSoft: "#0F0C00",
    line: "#695300",
    amber: "#FFCB00",
    amberSoft: "rgba(255,203,0,0.10)",
    amberDim: "#C5BD9E",
    sensorBg: "#000000",
    sensorPanel: "#020805",
    sensorLine: "rgba(0,255,159,0.35)",
    sensorActive: "rgba(0,255,159,0.12)",
    crtGreen: "#00FF9F",
    textPrimary: "#E6FFE6",
    textDim: "#93BAA7",
    danger: "#FF5454",
    dangerSoft: "rgba(255,84,84,0.10)",
    threat: {
        low: "#39FF14",
        medium: "#FFD93D",
        high: "#FF8C42",
        critical: "#FF5454",
    },
} as const;
