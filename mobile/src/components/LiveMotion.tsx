import React, { useSyncExternalStore } from "react";
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { MotionSnapshot } from "../services/motionMonitor";
import { MIN_OBSERVATIONS, REFERENCE_SECONDS } from "../services/motionReference";
import { motionMonitor } from "../services/sensors";
import { motionHistory } from "../tasks/motionTask";
import { colors } from "../theme/colors";
import { screenStyles } from "./Crt";

export function useLiveMotion() {
    return useSyncExternalStore(motionMonitor.subscribe, motionMonitor.getSnapshot);
}

function label({ state, result }: MotionSnapshot) {
    if (state === "paused" || state === "inactive") return "Em pausa";
    if (state === "starting") return "Iniciando…";
    if (state === "unavailable") return "Sensor indisponível";
    if (state === "silent") return "Sem sinal";
    if (!result || result.status === "insufficient_signal") return "Medindo…";
    if (result.status === "calibrating") return "Calibrando";
    if (result.status === "atypical") return "Variação incomum";
    return result.activity === "still" ? "Em repouso" : "Em movimento";
}

export function MotionLine() {
    const live = useLiveMotion();
    return (
        <View style={styles.summary}>
            <Text style={styles.title}>SAIFEN · MOVIMENTO</Text>
            <Text style={styles.readout}>
                {label(live)}{live.quality ? ` · ${live.quality.observed_hz.toFixed(0)} Hz` : ""}
            </Text>
        </View>
    );
}

function Progress({ count, title }: { count: number; title: string }) {
    const fraction = Math.min(1, count / MIN_OBSERVATIONS);
    const description = fraction === 1 ? "Pronto" : `${Math.round(fraction * REFERENCE_SECONDS)} / ${REFERENCE_SECONDS} s`;
    return (
        <View style={styles.progress} accessible accessibilityLabel={`${title}, ${description}`}>
            <View style={styles.row}>
                <Text style={styles.readout}>{title}</Text>
                <Text style={styles.value}>{description}</Text>
            </View>
            <View style={styles.track}><View style={[styles.fill, { width: `${fraction * 100}%` }]} /></View>
        </View>
    );
}

function BackgroundMotion({ paused }: { paused: boolean }) {
    const history = useSyncExternalStore(motionHistory.subscribe, motionHistory.getSnapshot);
    const { getSnapshot, subscribe } = motionMonitor.calibration;
    const { remember, recording, saving } = useSyncExternalStore(subscribe, getSnapshot);
    if (Platform.OS !== "ios") return null;
    if (history.status === "unsupported") return (
        <Text style={styles.note}>A análise em segundo plano exige a versão própria do SAIFEN para iPhone. No Expo Go, use o app aberto.</Text>
    );

    const request = (enabled: boolean) => {
        if (!enabled) return void motionHistory.setEnabled(false);
        Alert.alert("Aprender com outros apps abertos?",
            "O iOS registra o movimento do iPhone por até 12 h por solicitação e pode guardar as leituras por até 3 dias. O SAIFEN renova a coleta quando possível e guarda só o resumo local. Desligar impede novas análises e renovações. A solicitação em curso pode continuar até vencer.", [
                { text: "Cancelar", style: "cancel" },
                { text: "Ativar", onPress: () => void motionHistory.setEnabled(true) },
            ]);
    };
    return (
        <View style={styles.background}>
            <View style={styles.row}>
                <Text style={[styles.readout, { flex: 1 }]}>Aprender em segundo plano</Text>
                <Switch accessibilityLabel="Aprender em segundo plano" value={!!recording}
                    disabled={saving || !remember || paused || history.status === "requesting"}
                    trackColor={{ true: "#008455", false: "#46554C" }} onValueChange={request} />
            </View>
            {history.status === "denied" ? (
                <Pressable accessibilityRole="button" style={styles.erase} onPress={() => void Linking.openSettings()}>
                    <Text style={styles.value}>Permitir movimento nos Ajustes</Text>
                </Pressable>
            ) : history.status === "unavailable" ? (
                <Text style={styles.note}>Este aparelho não oferece a gravação do acelerômetro em segundo plano.</Text>
            ) : history.status === "error" ? (
                <Text style={styles.note} accessibilityRole="alert">Não foi possível atualizar a coleta. Confira a permissão de movimento e tente de novo.</Text>
            ) : recording ? <>
                <Text style={styles.value}>Solicitada até {new Date(recording.until).toLocaleString("pt-BR",
                    { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</Text>
                <Text style={styles.note}>
                    {history.pending ? "Aguardando as leituras mais recentes do iOS. " : ""}
                    {history.accepted > 0 ? `${history.accepted} intervalos de 2 s incorporados nesta sessão. ` : ""}
                    {history.deferred ? "A análise será feita ao voltar ao app." : "O iOS decide quando liberar as leituras e executar a análise."}
                </Text>
                <Text style={screenStyles.dim}>Ao pausar ou desligar, o SAIFEN deixa de usar novos dados. O iOS pode concluir a coleta já solicitada.</Text>
            </> : <Text style={styles.note}>
                {paused ? "Retome a análise antes de ativar a coleta." : !remember ? "Ative a memória local para continuar entre usos."
                    : history.status === "requesting" ? "Verificando a permissão de movimento…"
                    : "Use o acelerômetro enquanto outros apps estão abertos. O conteúdo deles fica privado."}
            </Text>}
        </View>
    );
}

export function LiveMotion() {
    const rememberLabel = Platform.OS === "ios" ? "Lembrar neste iPhone" : "Lembrar neste aparelho";
    const live = useLiveMotion();
    const calibration = motionMonitor.calibration;
    const summary = useSyncExternalStore(calibration.subscribe, calibration.getSnapshot);
    const { state, result, quality, trace, decisions } = live;
    const retry = state === "unavailable" || state === "silent";
    const paused = state === "paused";
    const action = retry ? "Tentar de novo" : paused ? "Retomar" : "Pausar";
    const reset = () => Alert.alert("Apagar sua referência?",
        "Apaga a calibração e desliga a memória e o uso em segundo plano. Gravações manuais e dados temporários do iOS ficam separados.", [
            { text: "Cancelar", style: "cancel" },
            { text: "Apagar", style: "destructive", onPress: async () => {
                await motionHistory.setEnabled(false);
                await motionMonitor.resetReference();
            } },
        ]);

    return (
        <>
            <View style={styles.panel}>
                <View style={styles.row}>
                    <View style={styles.summary}>
                        <Text style={styles.title}>MOVIMENTO</Text>
                        <Text style={[styles.headline, result?.status === "atypical" && { color: colors.warning }]}>
                            {label(live)}
                        </Text>
                    </View>
                    <Pressable accessibilityRole="button" onPress={() => {
                        if (!retry && !paused) void motionHistory.setEnabled(false);
                        void motionMonitor.setEnabled(retry || paused);
                    }}
                        style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
                        <Ionicons name={retry ? "refresh" : paused ? "play" : "pause"} color={colors.crtGreen} size={16}/>
                        <Text style={styles.value}>{action}</Text>
                    </Pressable>
                </View>
                {quality && trace ? <>
                    <View style={styles.chart} accessible accessibilityLabel="Variação da aceleração nos últimos quatro segundos">
                        {trace.map((peak, i) => (
                            <View key={i} style={[styles.bar, { height: Math.min(60, peak * 15) }]} />
                        ))}
                    </View>
                    <View style={styles.row}>
                        <Text style={screenStyles.dim}>Aceleração · 4 s</Text>
                        <Text style={styles.value}>{quality.observed_hz.toFixed(1)} Hz</Text>
                    </View>
                    <Text style={styles.readout}>Variação · {quality.dynamic_accel_rms_m_s2?.toFixed(2)} m/s²</Text>
                    <Text style={styles.readout}>Giro · {quality.gyro_magnitude_rms_rad_s == null
                        ? "sem leitura" : `${quality.gyro_magnitude_rms_rad_s.toFixed(2)} rad/s · ${Math.round((quality.gyro_coverage ?? 0) * 100)}% de cobertura`}</Text>
                    {result && "score" in result && decisions && (
                        <Text style={screenStyles.dim}>Desvio {result.score.toFixed(2)} · limite 1,00{"\n"}
                            {decisions.expected} leituras habituais · {decisions.atypical} incomuns</Text>
                    )}
                </> : <Text style={screenStyles.body}>{paused ? "Análise automática pausada." : retry
                    ? "Confira o acesso aos sensores e tente novamente." : "Aguardando sinal do aparelho…"}</Text>}
            </View>
            <Text style={styles.section}>SEU PADRÃO DE USO</Text>
            <Progress title="Repouso" count={summary.still} />
            <Progress title="Em movimento" count={summary.moving} />
            <Text style={styles.note}>
                {Math.min(summary.still, summary.moving) < MIN_OBSERVATIONS
                    ? "Use o aparelho normalmente. Cada situação precisa de 30 s de sinal válido, que podem ser acumulados aos poucos."
                    : "A referência se atualiza durante o uso. Uma variação incomum não identifica quem está com o aparelho."}
            </Text>
            <View style={styles.row}>
                <Text style={[styles.readout, { flex: 1 }]}>{rememberLabel}</Text>
                <Switch value={summary.remember} disabled={summary.saving}
                    accessibilityLabel={rememberLabel}
                    trackColor={{ true: "#008455", false: "#46554C" }}
                    onValueChange={async (next) => {
                        if (!next) await motionHistory.setEnabled(false);
                        await calibration.setRemember(next);
                    }} />
            </View>
            <Text style={styles.note}>{summary.remember
                ? "A calibração fica só neste aparelho, em um resumo numérico protegido."
                : "A referência fica na memória até fechar o app. As leituras brutas são descartadas."}</Text>
            {summary.error && <Text accessibilityRole="alert" style={[styles.note, { color: colors.warning }]}>{summary.error}</Text>}
            <BackgroundMotion paused={paused} />
            <Pressable accessibilityRole="button" disabled={summary.saving} onPress={reset}
                style={({ pressed }) => [styles.erase, pressed && styles.pressed]}>
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
                <Text style={[styles.readout, { color: colors.danger }]}>Apagar referência</Text>
            </Pressable>
        </>
    );
}

const styles = StyleSheet.create({
    summary: { flexShrink: 1, gap: 4 },
    background: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.accentDim, paddingTop: 12, gap: 8 },
    panel: { gap: 8, padding: 14, borderWidth: 1, borderColor: colors.accentDim, backgroundColor: colors.bgSoft },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 24 },
    title: { color: colors.crtGreen, fontFamily: "monospace", fontSize: 12, letterSpacing: 1 },
    section: { color: colors.crtGreen, fontFamily: "monospace", fontSize: 14, letterSpacing: 1.5, marginTop: 10 },
    headline: { color: colors.textPrimary, fontSize: 20, fontWeight: "600" },
    readout: { color: colors.textPrimary, fontFamily: "monospace", fontSize: 13, lineHeight: 19 },
    note: { color: colors.textDim, fontSize: 15, lineHeight: 21 },
    value: { color: colors.crtGreen, fontFamily: "monospace", fontSize: 13 },
    chart: { height: 66, flexDirection: "row", gap: 3, alignItems: "flex-end", borderBottomWidth: 1, borderColor: colors.accentDim },
    bar: { flex: 1, backgroundColor: colors.crtGreen },
    progress: { gap: 5 },
    track: { height: 4, backgroundColor: "#1B3629" },
    fill: { height: 4, backgroundColor: colors.crtGreen },
    control: { flexDirection: "row", gap: 5, alignItems: "center", minHeight: 44, maxWidth: "49%", paddingHorizontal: 9,
        borderColor: colors.accentDim, borderWidth: 1 },
    erase: { flexDirection: "row", gap: 8, alignItems: "center", minHeight: 44 },
    pressed: { backgroundColor: colors.accentDim },
});
