import React, { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, Text } from "react-native";

import { ActionButton, Readings, screenStyles } from "../components/Controls";
import { useSensorStream } from "../hooks/useSensorStream";
import { finalizeRecording } from "../services/recorder";
import {
    CAPTURE_RETENTION_DAYS, deleteSession, exportMeta, exportSession, listSessions,
} from "../services/sessionStore";
import { generateSyntheticImu } from "../services/syntheticImu";
import type { ImuSample, SessionMeta } from "../services/types";
import { DEFAULT_CAPTURE_MS, TARGET_HZ } from "../services/types";
import { effectiveHz } from "../services/imuMerge";
import { motionMonitor } from "../services/sensors";
import { useLiveMotion } from "../components/LiveMotion";

export function SensorTestScreen() {
    const { canSave, state, quality } = useLiveMotion();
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
        if (!ok) setError("Sensores indisponíveis. No simulador, use a opção “Simular 10 segundos”.");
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
        <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.content}>
            <Text accessibilityRole="header" style={screenStyles.title}>Gravação opcional</Text>
            <Text style={screenStyles.dim}>
                A calibração é automática. Use esta tela só para salvar ou exportar o sinal bruto
                de 10 s (~{TARGET_HZ} Hz). As novas gravações expiram em {CAPTURE_RETENTION_DAYS} dias.
            </Text>
            {stream.status === "running" ? <Readings
                title="Gravação manual"
                lines={[
                    `Gravando · ${stream.count} amostras`,
                    `${(stream.elapsedMs / 1000).toFixed(1)} / 10 s · ${hz.toFixed(1)} Hz`,
                    live
                        ? `a ${live.ax.toFixed(2)} ${live.ay.toFixed(2)} ${live.az.toFixed(2)}`
                        : "a —",
                    live && typeof live.gyro_age_ms === "number"
                        ? `g ${live.gx.toFixed(2)} ${live.gy.toFixed(2)} ${live.gz.toFixed(2)}`
                        : "g —",
                ]}
            /> : <Text style={screenStyles.body}>
                {canSave ? "Últimos 10 s disponíveis em memória."
                    : state === "live" ? `Aguardando 10 s contínuos · ${quality?.observed_hz.toFixed(1)} Hz`
                    : "Para salvar os últimos 10 s, ative a análise ao vivo em Sensores."}
            </Text>}
            {error ? <Text accessibilityRole="alert" style={screenStyles.error}>{error}</Text> : null}
            <ActionButton label="Salvar últimos 10 segundos" icon="save-outline" variant="primary" disabled={blocked || !canSave} onPress={() => {
                const samples = motionMonitor.capture();
                if (!samples) return setError("Aguarde 10 segundos de sinal contínuo.");
                void persist(samples, new Date(Date.now() - samples.at(-1)!.t), "sensor_test");
            }} />
            <ActionButton
                label={stream.status === "running" ? "Cancelar" : "Gravar uso habitual"}
                variant={stream.status === "running" ? "danger" : "secondary"}
                icon={stream.status === "running" ? "stop" : "recording-outline"}
                onPress={() => (stream.status === "running" ? stream.stop() : void onStart())}
                disabled={busy}
            />
            <ActionButton label="Simular 10 segundos" onPress={() => void onSimulate()} disabled={blocked} />
            {saved && (
                <Readings title={`Coleta ${index + 1} de ${sessions.length}`} lines={[
                    new Date(saved.started_at).toLocaleString("pt-BR"),
                    saved.capture?.source === "synthetic" || saved.activity?.endsWith("_sim")
                        ? "Simulada" : "Aparelho",
                    `${saved.n_samples} amostras · ${saved.sample_rate_effective_hz?.toFixed(1) ?? "—"} Hz`,
                    saved.expires_at ? `Expira em ${new Date(saved.expires_at).toLocaleDateString("pt-BR")}`
                        : "Coleta legada · exclusão manual",
                ]} />
            )}
            {sessions.length > 1 && <>
                <ActionButton label="Ver coleta mais antiga" onPress={() => setSaved(sessions[index + 1])}
                    disabled={blocked || index >= sessions.length - 1} />
                <ActionButton label="Ver coleta mais recente" onPress={() => setSaved(sessions[index - 1])}
                    disabled={blocked || index <= 0} />
            </>}
            <ActionButton
                label="Exportar sinal em JSONL" icon="share-outline"
                onPress={() => saved && exportSession(saved).catch((e: Error) => setError(e.message))}
                disabled={blocked || !saved}
            />
            <ActionButton
                label="Exportar metadados" icon="share-outline"
                onPress={() => saved && exportMeta(saved).catch((e: Error) => setError(e.message))}
                disabled={blocked || !saved}
            />
            {saved && <ActionButton variant="danger" label="Excluir coleta" icon="trash-outline" disabled={blocked} onPress={() => remove(saved)} />}
        </ScrollView>
    );
}
