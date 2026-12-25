import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { colors } from "../theme/colors";
import type { RootTabParamList } from "./types";

const items = [
    { key: "mapa", label: "Mapa", icon: "map-outline", selectedIcon: "map" },
    { key: "pontos", label: "Apoio", icon: "shield-checkmark-outline", selectedIcon: "shield-checkmark" },
    { key: "stats", label: "Dados", icon: "stats-chart-outline", selectedIcon: "stats-chart" },
    { key: "sensors", label: "Sensores", icon: "pulse-outline", selectedIcon: "pulse" },
] as const;

// The first three destinations share a single WebView and its in-memory filters.
export function NavigationBar({ state, navigation, insets }: BottomTabBarProps) {
    const route = state.routes[state.index];
    const active = route.name === "Sensors" ? "sensors" : (route.params as RootTabParamList["Map"])?.section ?? "mapa";
    return (
        <View style={[styles.bar, { paddingBottom: Math.max(6, insets.bottom),
            paddingLeft: insets.left, paddingRight: insets.right }]} accessibilityRole="tablist">
            {items.map(({ key, label, icon, selectedIcon }) => {
                const selected = key === active;
                const color = selected ? colors.amber : colors.textDim;
                return (
                    <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }}
                        accessibilityLabel={label}
                        onPress={() => {
                            if (key === "sensors") {
                                const target = state.routes.find((r) => r.name === "Sensors")!;
                                const event = navigation.emit({ type: "tabPress", target: target.key, canPreventDefault: true });
                                if (!event.defaultPrevented) navigation.navigate("Sensors");
                            } else navigation.navigate("Map", { section: key });
                        }}
                        style={({ pressed }) => [styles.item,
                            pressed && { backgroundColor: colors.bgSoft }]}>
                        <Ionicons name={selected ? selectedIcon : icon} size={23} color={color} />
                        <Text maxFontSizeMultiplier={1.5} style={[styles.label, { color }, selected && styles.selected]}>{label}</Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { flexDirection: "row", backgroundColor: colors.bg, borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: colors.line },
    item: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 56, paddingVertical: 6,
        gap: 3 },
    label: { textAlign: "center", fontSize: 12, fontWeight: "500" },
    selected: { fontWeight: "700" },
});
