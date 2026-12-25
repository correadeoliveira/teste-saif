import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { colors } from "../theme/colors";
import type { RootTabParamList } from "./types";

const items = [
    { key: "mapa", label: "Mapa", icon: "map-outline" },
    { key: "pontos", label: "Pontos", icon: "shield-checkmark-outline" },
    { key: "stats", label: "Stats", icon: "stats-chart-outline" },
    { key: "sensors", label: "Sensores", icon: "pulse-outline" },
] as const;

// The first three destinations share a single WebView and its in-memory filters.
export function NavigationBar({ state, navigation, insets }: BottomTabBarProps) {
    const route = state.routes[state.index];
    const active = route.name === "Sensors" ? "sensors" : (route.params as RootTabParamList["Map"])?.section ?? "mapa";
    return (
        <View style={[styles.bar, { paddingBottom: Math.max(6, insets.bottom),
            paddingLeft: insets.left, paddingRight: insets.right }]} accessibilityRole="tablist">
            {items.map(({ key, label, icon }) => {
                const selected = key === active;
                const tint = key === "sensors" ? colors.crtGreen : colors.amber;
                const color = selected ? tint : colors.tabInactive;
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
                        style={({ pressed }) => [styles.item, selected && { borderTopColor: tint },
                            pressed && { backgroundColor: colors.bgSoft }]}>
                        <Ionicons name={icon} size={21} color={color} />
                        <Text style={[styles.label, { color }]}>{label}</Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { flexDirection: "row", backgroundColor: colors.bg, borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: colors.amberLine },
    item: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 56, paddingVertical: 6,
        gap: 4, borderTopWidth: 2, borderColor: "transparent" },
    label: { fontFamily: "monospace", textAlign: "center", textTransform: "uppercase", fontSize: 11, letterSpacing: 0.5 },
});
