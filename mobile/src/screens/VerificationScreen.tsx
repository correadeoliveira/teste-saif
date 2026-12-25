import React from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { CrtButton, screenStyles } from "../components/Crt";
import type { SensorsStackParamList } from "../navigation/types";


type Nav = NativeStackNavigationProp<SensorsStackParamList, "Verification">;

export function VerificationScreen() {
    const nav = useNavigation<Nav>();

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text style={screenStyles.title}>MOVIMENTO</Text>
            <Text style={screenStyles.body}>
                Compare uma leitura de 10 segundos com seu padrão de uso. A captura fica só na memória.
            </Text>
            <Text style={screenStyles.dim}>
                Se o padrão ainda estiver em calibração, continue usando o app normalmente.
            </Text>
            <CrtButton
                label="CONTINUAR" onPress={() => nav.navigate("Collecting")}
            />
        </ScrollView>
    );
}
