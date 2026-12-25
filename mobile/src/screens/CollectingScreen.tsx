import React, { useState } from "react";
import { ScrollView, Text } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { ActionButton, Readings, screenStyles } from "../components/Controls";
import { useSensorStream } from "../hooks/useSensorStream";
import type { SensorsStackParamList } from "../navigation/types";
import { effectiveHz } from "../services/imuMerge";
import { loadMotionModel } from "../services/modelLoader";
import { motionMonitor } from "../services/sensors";
import { analyzeMotion } from "../services/motion";
import { simulateWalking } from "../services/syntheticImu";
import { logMotionAnalysis } from "../services/telemetry";
import type { ImuSample } from "../services/types";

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
            if (!(await stream.start())) setError("Acelerômetro indisponível. Confira a permissão ou simule com dados de exemplo.");
        } finally {
            setStarting(false);
        }
    };

    const hz = effectiveHz(stream.count, Math.max(stream.elapsedMs, 1));
    const running = stream.status === "running";
    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text accessibilityRole="header" style={screenStyles.title}>Análise de 10 segundos</Text>
            <Readings
                title="Leitura"
                lines={[
                    `${running ? "Medindo" : "Pronto"} · ${stream.count} amostras`,
                    `${(stream.elapsedMs / 1000).toFixed(1)} / 10 s · ${hz.toFixed(1)} Hz`,
                ]}
            />
            {error ? <Text accessibilityRole="alert" style={screenStyles.error}>{error}</Text> : null}
            <ActionButton
                label={starting ? "Iniciando…" : running ? "Cancelar" : "Iniciar leitura"}
                variant={running ? "danger" : "primary"}
                icon={running ? "stop" : "play"}
                onPress={() => (running ? stream.stop() : void onStart())}
                disabled={starting}
            />
            <ActionButton
                label="Simular com dados de exemplo"
                onPress={() => finish(simulateWalking(), true)}
                disabled={running || starting}
            />
        </ScrollView>
    );
}
