import React from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";

import { CrtButton, Hud, screenStyles } from "../components/Crt";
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
        calibrating: "CALIBRANDO",
        expected: "MOVIMENTO HABITUAL",
        atypical: "MOVIMENTO ATÍPICO",
        insufficient_signal: "SINAL INSUFICIENTE",
        model_unavailable: "REFERÊNCIA INDISPONÍVEL",
    }[result.status];

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text style={screenStyles.title}>{params.simulated ? "SIMULAÇÃO" : "SEU PADRÃO DE USO"}</Text>
            {params.simulated && <Text style={screenStyles.dim}>Referência demonstrativa. A simulação não altera sua calibração.</Text>}
            <Hud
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
            <CrtButton label="NOVA ANÁLISE" onPress={() => nav.replace("Collecting")} />
            <CrtButton label="MAPA" onPress={() => nav.navigate("Map", { section: "mapa" })} />
        </ScrollView>
    );
}
