import React from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";

import { ActionButton, Readings, screenStyles } from "../components/Controls";
import type { SensorsNav, SensorsStackParamList } from "../navigation/types";
import { MOTION_CONTEXT_NAMES } from "../services/motion";

type Nav = SensorsNav<"Result">;
type R = RouteProp<SensorsStackParamList, "Result">;

export function ResultScreen() {
    const nav = useNavigation<Nav>();
    const { params } = useRoute<R>();
    const result = params?.result ?? { status: "model_unavailable", n_windows: 0 };
    const scored = result.status === "expected" || result.status === "atypical";

    const title = {
        calibrating: "Calibrando",
        expected: "Movimento habitual",
        atypical: "Movimento atípico",
        insufficient_signal: "Sinal insuficiente",
        model_unavailable: "Referência indisponível",
    }[result.status];

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text accessibilityRole="header" style={screenStyles.title}>{params.simulated ? "Simulação" : "Seu padrão de uso"}</Text>
            {params.simulated && <Text style={screenStyles.dim}>Referência demonstrativa. A simulação não altera sua calibração.</Text>}
            <Readings
                title={title}
                lines={scored ? [
                    "activity" in result ? (result.activity === "still" ? "Repouso" : "Em movimento") : MOTION_CONTEXT_NAMES[result.context],
                    `Desvio ${result.score.toFixed(2)} · limite 1,00`,
                    `Janelas válidas · ${result.n_windows}`,
                ] : [result.status === "calibrating" ? "Continue usando o aparelho para completar a referência."
                    : result.status === "insufficient_signal"
                    ? `Janelas válidas · ${result.n_windows} de 2 necessárias`
                    : "O modelo de movimento está indisponível."]}
            />
            <ActionButton label="Nova análise" variant="primary" icon="refresh" onPress={() => nav.replace("Collecting")} />
            <ActionButton label="Ver mapa" icon="map-outline" onPress={() => nav.navigate("Map", { section: "mapa" })} />
        </ScrollView>
    );
}
