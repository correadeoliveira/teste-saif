import React, { useMemo, useState } from "react";
import { ScrollView, Text } from "react-native";

import { ActionButton, Readings, screenStyles } from "../components/Controls";
import { useSensorStream } from "../hooks/useSensorStream";
import { analyzeMotion } from "../services/motion";
import { loadMotionModel } from "../services/modelLoader";
import { simulateWalking } from "../services/syntheticImu";
import { DEFAULT_CAPTURE_MS, TARGET_HZ, WINDOW_MS } from "../services/types";
import { effectiveHz } from "../services/imuMerge";

export function DebugScreen() {
    const model = loadMotionModel();
    const [lastScore, setLastScore] = useState<string>("—");
    const stream = useSensorStream({ durationMs: DEFAULT_CAPTURE_MS });
    const hz = effectiveHz(stream.count, Math.max(stream.elapsedMs, 1));

    const replay = () => {
        const r = analyzeMotion(simulateWalking(), model);
        setLastScore("score" in r ? `${r.status} ${r.score.toFixed(4)} · ${r.n_windows} janelas` : r.status);
    };

    const liveLine = useMemo(() => {
        const s = stream.live;
        if (!s) return "imu —";
        return `a ${s.ax.toFixed(2)} ${s.ay.toFixed(2)} ${s.az.toFixed(2)}  g ${s.gx.toFixed(2)} ${s.gy.toFixed(2)} ${s.gz.toFixed(2)}`;
    }, [stream.live]);

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text accessibilityRole="header" style={screenStyles.title}>Sensores e simulação</Text>
            <Readings
                title="Modelo de exemplo"
                lines={[
                    `Versão ${model?.version ?? "—"} · ${model?.type ?? "—"}`,
                    `Alvo ${TARGET_HZ} Hz · ${WINDOW_MS} ms · ${model?.feature_names.length ?? 0} atributos`,
                    `${hz.toFixed(1)} Hz · ${stream.count} amostras`,
                    liveLine,
                    `Simulação · ${lastScore}`,
                ]}
            />
            {stream.status === "unavailable" && (
                <Text accessibilityRole="alert" style={screenStyles.error}>
                    Sensor indisponível. Confira as permissões ou simule com dados de exemplo.
                </Text>
            )}
            <ActionButton
                label={stream.status === "running" ? "Parar leitura" : "Iniciar leitura"}
                variant={stream.status === "running" ? "danger" : "primary"}
                onPress={() => (stream.status === "running" ? stream.stop() : void stream.start())}
            />
            <ActionButton label="Simular com dados de exemplo" onPress={replay} />
        </ScrollView>
    );
}
