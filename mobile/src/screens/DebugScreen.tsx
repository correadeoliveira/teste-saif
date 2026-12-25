import React, { useMemo, useState } from "react";
import { ScrollView, Text } from "react-native";

import { CrtButton, Hud, screenStyles } from "../components/Crt";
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
        setLastScore("score" in r ? `${r.status} ${r.score.toFixed(4)} win=${r.n_windows}` : r.status);
    };

    const liveLine = useMemo(() => {
        const s = stream.live;
        if (!s) return "imu —";
        return `a ${s.ax.toFixed(2)} ${s.ay.toFixed(2)} ${s.az.toFixed(2)}  g ${s.gx.toFixed(2)} ${s.gy.toFixed(2)} ${s.gz.toFixed(2)}`;
    }, [stream.live]);

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text style={screenStyles.title}>SENSORES E SIMULAÇÃO</Text>
            <Hud
                title="MODELO DE EXEMPLO"
                lines={[
                    `model: ${model?.version ?? "—"}  type: ${model?.type ?? "—"}`,
                    `target_hz: ${TARGET_HZ}  window_ms: ${WINDOW_MS}  features: ${model?.feature_names.length ?? 0}`,
                    `live_hz≈${hz.toFixed(1)}  samples: ${stream.count}`,
                    liveLine,
                    `Simulação · ${lastScore}`,
                ]}
            />
            <CrtButton
                label={stream.status === "running" ? "PARAR LEITURA" : "INICIAR LEITURA"}
                onPress={() => (stream.status === "running" ? stream.stop() : void stream.start())}
            />
            <CrtButton label="SIMULAR COM DADOS DE EXEMPLO" onPress={replay} />
        </ScrollView>
    );
}
