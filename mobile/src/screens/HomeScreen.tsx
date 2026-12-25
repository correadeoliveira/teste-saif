import React from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { CrtButton, screenStyles } from "../components/Crt";
import { LiveMotion } from "../components/LiveMotion";
import type { SensorsNav } from "../navigation/types";

type Nav = SensorsNav<"SensorsHome">;

export function HomeScreen() {
    const nav = useNavigation<Nav>();
    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content} contentInsetAdjustmentBehavior="automatic">
            <LiveMotion />
            <Text style={screenStyles.title}>FERRAMENTAS</Text>
            <CrtButton label="ANALISAR 10 SEGUNDOS" onPress={() => nav.navigate("Verification")} />
            <CrtButton label="GRAVAR E EXPORTAR" onPress={() => nav.navigate("SensorTest")} />
            <CrtButton label="DIAGNÓSTICO" onPress={() => nav.navigate("Debug")} />
        </ScrollView>
    );
}
