import React from "react";
import { Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { CrtButton, screenStyles } from "../components/Crt";
import type { SensorsNav } from "../navigation/types";

type Nav = SensorsNav<"SensorsHome">;

export function HomeScreen() {
    const nav = useNavigation<Nav>();
    return (
        <View style={screenStyles.root}>
            <Text style={screenStyles.title}>SAIFEN · SENSORES</Text>
            <Text style={screenStyles.body}>
                Análise local do movimento do aparelho.
            </Text>
            <CrtButton label="ANALISAR MOVIMENTO" onPress={() => nav.navigate("Verification")} />
            <CrtButton label="TEST SENSORS" onPress={() => nav.navigate("SensorTest")} />
            <CrtButton label="DEBUG" onPress={() => nav.navigate("Debug")} />
        </View>
    );
}
