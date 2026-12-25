import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "../theme/colors";

type ActionProps = {
    label: string;
    onPress: () => void;
    icon?: keyof typeof Ionicons.glyphMap;
    disabled?: boolean;
    variant?: "primary" | "secondary" | "danger";
};

export function ActionButton({ label, onPress, icon, disabled, variant = "secondary" }: ActionProps) {
    const color = disabled ? colors.textDim : variant === "primary" ? colors.bg :
        variant === "danger" ? colors.danger : colors.textPrimary;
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
                pressed && !disabled && styles.pressed,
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
    root: { flex: 1, backgroundColor: colors.bg },
    content: { gap: 14, padding: 20, paddingBottom: 36 },
    title: { color: colors.textPrimary, fontWeight: "700", fontSize: 22, letterSpacing: -0.4 },
    body: { color: colors.textPrimary, fontSize: 16, lineHeight: 23 },
    dim: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
    error: { color: colors.danger, fontSize: 15, lineHeight: 21 },
});

const styles = StyleSheet.create({
    button: {
        minHeight: 48, flexDirection: "row", gap: 8, justifyContent: "center",
        alignItems: "center", paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14,
    },
    primary: { backgroundColor: colors.amber },
    secondary: { backgroundColor: colors.bgSoft, borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth },
    danger: { backgroundColor: colors.dangerSoft },
    disabled: { backgroundColor: colors.bgSoft, borderWidth: 0, opacity: 0.65 },
    pressed: { opacity: 0.72 },
    buttonText: { textAlign: "center", fontWeight: "600", fontSize: 16, flexShrink: 1 },
    readings: { borderRadius: 16, backgroundColor: colors.bgSoft, padding: 16, gap: 7 },
    readingsTitle: { color: colors.textPrimary, fontWeight: "600", fontSize: 17, marginBottom: 3 },
    reading: { color: colors.textDim, fontSize: 15, lineHeight: 21, fontVariant: ["tabular-nums"] },
});
