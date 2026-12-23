import React, { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, Text } from "react-native";

import { CrtButton, Hud, screenStyles } from "../components/Crt";
import { useSensorStream } from "../hooks/useSensorStream";
import { finalizeRecording } from "../services/recorder";
import {
    CAPTURE_RETENTION_DAYS, deleteSession, exportMeta, exportSession, listSessions,
} from "../services/sessionStore";
import { generateSyntheticImu } from "../services/syntheticImu";
import type { ImuSample, SessionMeta } from "../services/types";
import { DEFAULT_CAPTURE_MS, TARGET_HZ } from "../services/types";
import { effectiveHz } from "../services/imuMerge";

export function SensorTestScreen() {
    const [saved, setSaved] = useState<SessionMeta | null>(null);
    const [sessions, setSessions] = useState<SessionMeta[]>([]);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const startedAt = React.useRef<Date>(new Date());
    useEffect(() => {
        listSessions().then((items) => {
            setSessions(items.reverse());
            setSaved(items[0] ?? null);
        }).catch(() => setError("Falha ao abrir o histórico de coletas."))
            .finally(() => setBusy(false));
    }, []);

    const persist = useCallback(async (samples: ImuSample[], started: Date, activity: string) => {
        setError(null);
        setBusy(true);
        try {
            const meta = await finalizeRecording({
                samples,
                startedAt: started,
                activity,
                label: "unlabeled",
                motionLabel: activity === "sensor_test" ? "normal_presumed" : undefined,
            });
            setSaved(meta);
            setSessions((old) => [meta, ...old]);
        } catch {
            setError(samples.length ? "Falha ao salvar a captura. Tente novamente."
                : "O sensor não enviou amostras. Tente novamente.");
        } finally {
            setBusy(false);
        }
    }, []);

    const stream = useSensorStream({
        durationMs: DEFAULT_CAPTURE_MS,
        onComplete: (samples) => {
            void persist(samples, startedAt.current, "sensor_test");
        },
    });

    const onStart = async () => {
        setError(null);
        setBusy(true);
        startedAt.current = new Date();
        const ok = await stream.start();
        setBusy(false);
        if (!ok) setError("Sensores indisponíveis. Use SIMULAR 10s no simulador.");
    };

    const onSimulate = async () => {
        setError(null);
        const started = new Date();
        const samples = generateSyntheticImu(DEFAULT_CAPTURE_MS, "genuine", TARGET_HZ, Date.now());
        await persist(samples, started, "sensor_test_sim");
    };

    const hz = effectiveHz(stream.count, Math.max(stream.elapsedMs, 1));
    const live = stream.live;
    const blocked = busy || stream.status === "running";
    const index = saved ? sessions.indexOf(saved) : -1;
    const remove = (session: SessionMeta) => {
        Alert.alert("Excluir coleta?", "O sinal e o manifesto serão apagados deste aparelho.", [
            { text: "Cancelar", style: "cancel" },
            { text: "Excluir", style: "destructive", onPress: async () => {
                setBusy(true);
                try {
                    await deleteSession(session);
                    const remaining = sessions.filter((item) => item !== session);
                    setSessions(remaining);
                    setSaved(remaining[0] ?? null);
                    setError(null);
                } catch {
                    setError("Falha ao excluir a coleta. Tente novamente.");
                } finally {
                    setBusy(false);
                }
            } },
        ]);
    };

    return (
        <ScrollView style={screenStyles.root} contentContainerStyle={{ gap: 12, paddingBottom: 48 }}>
            <Text style={screenStyles.title}>TEST SENSORS</Text>
            <Text style={screenStyles.dim}>
                Grave 10 segundos de uso habitual (~{TARGET_HZ} Hz). Ao abrir esta tela, o app
                apaga as novas coletas com mais de {CAPTURE_RETENTION_DAYS} dias.
            </Text>
            <Hud
                title="IMU"
                lines={[
                    `status: ${stream.status}  samples: ${stream.count}`,
                    `t: ${(stream.elapsedMs / 1000).toFixed(1)}s / 10.0s  hz≈${hz.toFixed(1)}`,
                    live
                        ? `a ${live.ax.toFixed(2)} ${live.ay.toFixed(2)} ${live.az.toFixed(2)}`
                        : "a —",
                    live
                        ? `g ${live.gx.toFixed(2)} ${live.gy.toFixed(2)} ${live.gz.toFixed(2)}`
                        : "g —",
                ]}
            />
            {error ? <Text style={[screenStyles.body, { color: "#FF5454" }]}>{error}</Text> : null}
            <CrtButton
                label={stream.status === "running" ? "STOP" : "COLETAR USO HABITUAL"}
                onPress={() => (stream.status === "running" ? stream.stop() : void onStart())}
                disabled={busy}
            />
            <CrtButton label="SIMULAR 10s" onPress={() => void onSimulate()} disabled={blocked} />
            {saved && (
                <Hud title={`COLETA ${index + 1} DE ${sessions.length}`} lines={[
                    new Date(saved.started_at).toLocaleString("pt-BR"),
                    saved.capture?.source === "synthetic" || saved.activity?.endsWith("_sim")
                        ? "Simulada" : "Aparelho",
                    `${saved.n_samples} amostras · ${saved.sample_rate_effective_hz?.toFixed(1) ?? "—"} Hz`,
                    saved.expires_at ? `Expira em ${new Date(saved.expires_at).toLocaleDateString("pt-BR")}`
                        : "Coleta legada · exclusão manual",
                ]} />
            )}
            {sessions.length > 1 && <>
                <CrtButton label="MAIS ANTIGA" onPress={() => setSaved(sessions[index + 1])}
                    disabled={blocked || index >= sessions.length - 1} />
                <CrtButton label="MAIS RECENTE" onPress={() => setSaved(sessions[index - 1])}
                    disabled={blocked || index <= 0} />
            </>}
            <CrtButton
                label="EXPORT JSONL"
                onPress={() => saved && exportSession(saved).catch((e: Error) => setError(e.message))}
                disabled={blocked || !saved}
            />
            <CrtButton
                label="EXPORT META"
                onPress={() => saved && exportMeta(saved).catch((e: Error) => setError(e.message))}
                disabled={blocked || !saved}
            />
            {saved && <CrtButton danger label="EXCLUIR COLETA" disabled={blocked} onPress={() => remove(saved)} />}
        </ScrollView>
    );
}
