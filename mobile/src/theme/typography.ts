import { Platform } from "react-native";

export const mono = Platform.OS === "ios" ? "Menlo" : "monospace";

export const controlText = {
    fontFamily: mono,
    textTransform: "uppercase",
    letterSpacing: 1,
} as const;
