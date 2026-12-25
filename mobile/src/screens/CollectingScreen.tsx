import React, { useState } from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { CrtButton, Hud, screenStyles } from "../components/Crt";
import { useSensorStream } from "../hooks/useSensorStream";
import type { SensorsStackParamList } from "../navigation/types";
import { effectiveHz } from "../services/imuMerge";
import { loadMotionModel } from "../services/modelLoader";
import { motionMonitor } from "../services/sensors";
import { analyzeMotion } from "../services/motion";
import { simulateWalking } from "../services/syntheticImu";
import { logMotionAnalysis } from "../services/telemetry";
import type { ImuSample } from "../services/types";
import { colors } from "../theme/colors";

type Nav = NativeStackNavigationProp<SensorsStackParamList, "Collecting">;

export function CollectingScreen() {
    const nav = useNavigation<Nav>();
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const finish = (samples: ImuSample[], simulated: boolean) => {
        if (!simulated) {
            nav.replace("Result", { result: motionMonitor.calibration.compare(samples), simulated: false });
            return;
        }
        const model = loadMotionModel();
        const start = performance.now();
        const result = analyzeMotion(samples, model);
        logMotionAnalysis(result, performance.now() - start, simulated, model, samples);
        nav.replace("Result", { result, simulated });
    };
    const stream = useSensorStream({
        onComplete: (samples) => finish(samples, false),
    });

    const onStart = async () => {
        setError(null);
        setStarting(true);
        try {
            if (!(await stream.start())) setError("Acelerômetro indisponível. Use SIMULAR.");
        } finally {
            setStarting(false);
        }
    };

    const hz = effectiveHz(stream.count, Math.max(stream.elapsedMs, 1));
    const running = stream.status === "running";
    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text style={screenStyles.title}>ANÁLISE DE 10 S</Text>
            <Hud
                title="LEITURA"
                lines={[
                    `${running ? "Medindo" : "Pronto"} · ${stream.count} amostras`,
                    `${(stream.elapsedMs / 1000).toFixed(1)} / 10 s · ${hz.toFixed(1)} Hz`,
                ]}
            />
            {error ? <Text style={[screenStyles.body, { color: colors.danger }]}>{error}</Text> : null}
            <CrtButton
                label={running ? "CANCELAR" : "INICIAR 10 S"}
                onPress={() => (running ? stream.stop() : void onStart())}
                disabled={starting}
            />
            <CrtButton
                label="SIMULAR COM DADOS DE EXEMPLO"
                onPress={() => finish(simulateWalking(), true)}
                disabled={running || starting}
            />
        </ScrollView>
    );
}
