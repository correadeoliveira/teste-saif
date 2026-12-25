import React from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { ActionButton, screenStyles } from "../components/Controls";
import type { SensorsStackParamList } from "../navigation/types";


type Nav = NativeStackNavigationProp<SensorsStackParamList, "Verification">;

export function VerificationScreen() {
    const nav = useNavigation<Nav>();

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text accessibilityRole="header" style={screenStyles.title}>Comparar movimento</Text>
            <Text style={screenStyles.body}>
                A leitura leva 10 segundos e fica só na memória. Você pode comparar o resultado com seu padrão de uso.
            </Text>
            <Text style={screenStyles.dim}>
                Se o padrão ainda estiver em calibração, continue usando o app normalmente.
            </Text>
            <ActionButton
                label="Continuar" variant="primary" onPress={() => nav.navigate("Collecting")}
            />
        </ScrollView>
    );
}
