import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "../theme/colors";
import { controlText, mono } from "../theme/typography";

type ActionProps = {
    label: string;
    onPress: () => void;
    icon?: keyof typeof Ionicons.glyphMap;
    disabled?: boolean;
    variant?: "primary" | "secondary" | "danger" | "map" | "mapSecondary";
};

export function ActionButton({ label, onPress, icon, disabled, variant = "secondary" }: ActionProps) {
    const color = disabled ? colors.textDim : styles[variant].borderColor;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!disabled }}
            onPress={onPress}
            disabled={disabled}
            style={({ pressed }) => [
                styles.button,
                styles[variant],
                disabled && styles.disabled,
                pressed && !disabled && (variant === "secondary" ? styles.pressedSensor : styles.pressed),
            ]}
        >
            {icon && <Ionicons name={icon} color={color} size={19} />}
            <Text style={[styles.buttonText, { color }]}>{label}</Text>
        </Pressable>
    );
}

export function Readings({ title, lines }: { title: string; lines: string[] }) {
    return (
        <View style={styles.readings}>
            <Text accessibilityRole="header" style={styles.readingsTitle}>{title}</Text>
            {lines.map((line, i) => (
                <Text key={i} style={styles.reading}>{line}</Text>
            ))}
        </View>
    );
}

export const screenStyles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.sensorBg },
    content: { gap: 14, padding: 20, paddingBottom: 36 },
    title: { ...controlText, color: colors.crtGreen, fontSize: 17, letterSpacing: 1.5, fontWeight: "700" },
    body: { fontFamily: mono, color: colors.textPrimary, fontSize: 15, lineHeight: 22 },
    dim: { fontFamily: mono, color: colors.textDim, fontSize: 14, lineHeight: 20 },
    error: { fontFamily: mono, color: colors.danger, fontSize: 15, lineHeight: 21 },
});

const styles = StyleSheet.create({
    button: {
        minHeight: 48, flexDirection: "row", gap: 8, justifyContent: "center",
        alignItems: "center", paddingVertical: 12, paddingHorizontal: 14, borderWidth: 1,
    },
    primary: { backgroundColor: colors.sensorActive, borderColor: colors.crtGreen },
    secondary: { borderColor: colors.crtGreen },
    map: { backgroundColor: colors.amberSoft, borderColor: colors.amber },
    mapSecondary: { borderColor: colors.amberDim },
    danger: { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
    disabled: { backgroundColor: "transparent", borderColor: colors.textDim, opacity: 0.65 },
    pressed: { opacity: 0.72 },
    pressedSensor: { backgroundColor: colors.sensorActive },
    buttonText: { ...controlText, textAlign: "center", fontWeight: "700", fontSize: 14, flexShrink: 1 },
    readings: {
        borderWidth: 1, borderColor: colors.sensorLine, backgroundColor: colors.sensorPanel, padding: 16, gap: 7,
    },
    readingsTitle: { ...controlText, color: colors.crtGreen, fontSize: 15, marginBottom: 3 },
    reading: { fontFamily: mono, color: colors.textPrimary, fontSize: 14, lineHeight: 21 },
});
