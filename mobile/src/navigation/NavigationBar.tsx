import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { colors } from "../theme/colors";
import { controlText } from "../theme/typography";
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
            paddingLeft: insets.left + 6, paddingRight: insets.right + 6 }]} accessibilityRole="tablist">
            {items.map(({ key, label, icon, selectedIcon }) => {
                const selected = key === active;
                const sensors = key === "sensors";
                const tint = sensors ? colors.crtGreen : colors.amber;
                const color = selected ? tint : colors.amberDim;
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
                        style={({ pressed }) => [
                            styles.item,
                            selected && { borderColor: tint },
                            (selected || pressed) && { backgroundColor: sensors ? colors.sensorActive : colors.amberSoft },
                        ]}>
                        <Ionicons name={selected ? selectedIcon : icon} size={23} color={color} />
                        <Text maxFontSizeMultiplier={1.5} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
                            style={[styles.label, { color }, selected && styles.selected]}>{label}</Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: {
        flexDirection: "row", backgroundColor: colors.bg, borderTopWidth: 1, borderColor: colors.line,
        paddingTop: 4, gap: 4,
    },
    item: {
        flex: 1, alignItems: "center", justifyContent: "center", minHeight: 51, paddingVertical: 4,
        gap: 3, borderRadius: 2, borderWidth: 1, borderColor: "transparent",
    },
    label: { ...controlText, textAlign: "center", fontSize: 11, letterSpacing: 0.6 },
    selected: { fontWeight: "700" },
});
