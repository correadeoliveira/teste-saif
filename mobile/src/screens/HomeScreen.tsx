import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";

import { screenStyles } from "../components/Controls";
import { LiveMotion } from "../components/LiveMotion";
import { colors } from "../theme/colors";
import { controlText } from "../theme/typography";
import type { SensorsNav } from "../navigation/types";

type Nav = SensorsNav<"SensorsHome">;

const tools = [
    { page: "Verification", icon: "pulse-outline", label: "Analisar 10 segundos" },
    { page: "SensorTest", icon: "recording-outline", label: "Gravar e exportar" },
    { page: "Debug", icon: "options-outline", label: "Diagnóstico" },
] as const;

export function HomeScreen() {
    const nav = useNavigation<Nav>();
    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}
            contentInsetAdjustmentBehavior="automatic">
            <LiveMotion />
            <Text accessibilityRole="header" style={screenStyles.title}>Ferramentas</Text>
            <View>
                {tools.map(({ page, icon, label }) => (
                    <Pressable key={page} accessibilityRole="button" accessibilityLabel={label}
                        onPress={() => nav.navigate(page)} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
                        <Ionicons name={icon} size={22} color={colors.crtGreen} />
                        <Text style={styles.label}>{label}</Text>
                        <Ionicons name="chevron-forward" size={17} color={colors.textDim} />
                    </Pressable>
                ))}
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    tool: {
        minHeight: 54, paddingVertical: 10, flexDirection: "row", gap: 12, alignItems: "center",
        borderTopWidth: 1, borderColor: colors.sensorLine,
    },
    label: { ...controlText, flex: 1, fontSize: 14, color: colors.crtGreen },
    pressed: { backgroundColor: colors.sensorActive },
});
