import React from "react";
import { Text, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";

import { CrtButton, Hud, screenStyles } from "../components/Crt";
import type { SensorsNav, SensorsStackParamList } from "../navigation/types";
import { MOTION_CONTEXT_NAMES } from "../services/motion";
import { loadMotionModel } from "../services/modelLoader";

type Nav = SensorsNav<"Result">;
type R = RouteProp<SensorsStackParamList, "Result">;

export function ResultScreen() {
    const nav = useNavigation<Nav>();
    const { params } = useRoute<R>();
    const model = loadMotionModel();
    const result = params?.result ?? { status: "model_unavailable", n_windows: 0 };
    const scored = result.status === "expected" || result.status === "atypical";

    const title = {
        expected: "MOVIMENTO ESPERADO",
        atypical: "MOVIMENTO ATÍPICO",
        insufficient_signal: "SINAL INSUFICIENTE",
        model_unavailable: "REFERÊNCIA INDISPONÍVEL",
    }[result.status];

    return (
        <View style={screenStyles.root}>
            <Text style={screenStyles.title}>RESULT</Text>
            {params?.simulated || model?.evaluation_mode === "synthetic_demo" ? (
                <Text style={screenStyles.dim}>
                    {params?.simulated ? "Captura simulada" : "Referência demonstrativa"}
                </Text>
            ) : null}
            <Hud
                title={title}
                lines={scored ? [
                    `Referência mais próxima · ${MOTION_CONTEXT_NAMES[result.context]}`,
                    `Desvio ${result.score.toFixed(2)} · limite 1,00`,
                    `Janelas válidas · ${result.n_windows}`,
                ] : [result.status === "insufficient_signal"
                    ? `Janelas válidas · ${result.n_windows} de 2 necessárias`
                    : "O modelo de movimento está indisponível."]}
            />
            <CrtButton label="NOVA ANÁLISE" onPress={() => nav.replace("Collecting")} />
            <CrtButton label="MAPA" onPress={() => nav.navigate("Map")} />
        </View>
    );
}
