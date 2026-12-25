import React, { useSyncExternalStore } from "react";
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { MotionSnapshot } from "../services/motionMonitor";
import { MIN_OBSERVATIONS, REFERENCE_SECONDS } from "../services/motionReference";
import { motionMonitor } from "../services/sensors";
import { motionHistory } from "../tasks/motionTask";
import { colors } from "../theme/colors";
import { controlText, mono } from "../theme/typography";
import { screenStyles } from "./Controls";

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

function statusColor({ state, result }: MotionSnapshot) {
    if (state === "silent" || state === "unavailable" || result?.status === "atypical") return colors.amber;
    return state === "live" ? colors.crtGreen : colors.textDim;
}

export function MotionLine() {
    const live = useLiveMotion();
    const { width, fontScale } = useWindowDimensions();
    const compact = width < 365 || fontScale > 1.1;
    const tint = statusColor(live);
    const frequency = live.quality ? `, ${live.quality.observed_hz.toFixed(0)} Hz` : "";
    return (
        <View style={[styles.brand, compact && styles.compact]}>
            <View style={styles.wordmark} accessible accessibilityLabel="SAIFEN">
                <View style={styles.symbol}>
                    <Ionicons name="shield" size={30} color={colors.amber} />
                    <Ionicons name="navigate" size={15} color={colors.bg} style={styles.arrow} />
                </View>
                <Text allowFontScaling={false} style={styles.logo}>SAIFEN</Text>
            </View>
            <View style={styles.signal} accessible accessibilityLabel={`Movimento, ${label(live)}${frequency}`}>
                <Ionicons name={live.state === "paused" ? "pause" : "pulse-outline"} size={16} color={tint} />
                <Text maxFontSizeMultiplier={1.5} style={[styles.signalText, { color: tint }]}>{label(live)}</Text>
            </View>
        </View>
    );
}

function Progress({ count, title }: { count: number; title: string }) {
    const fraction = Math.min(1, count / MIN_OBSERVATIONS);
    const description = fraction === 1 ? "Pronto" : `${Math.round(fraction * REFERENCE_SECONDS)} / ${REFERENCE_SECONDS} s`;
    return (
        <View style={styles.progress} accessible accessibilityRole="progressbar" accessibilityLabel={title}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100), text: description }}>
            <View style={styles.row}>
                <Text style={styles.readout}>{title}</Text>
                <Text style={styles.value}>{description}</Text>
            </View>
            <View style={styles.track}><View style={[styles.fill, { width: `${fraction * 100}%` }]} /></View>
        </View>
    );
}

const switchColors = { true: "#008455", false: "#46554C" };

function BackgroundMotion({ paused }: { paused: boolean }) {
    const history = useSyncExternalStore(motionHistory.subscribe, motionHistory.getSnapshot);
    const { getSnapshot, subscribe } = motionMonitor.calibration;
    const { remember, recording, saving } = useSyncExternalStore(subscribe, getSnapshot);
    if (Platform.OS !== "ios") return null;
    if (history.status === "unsupported") return (
        <Text style={styles.note}>No Expo Go, mantenha o app aberto. Para analisar em segundo plano, use a versão própria do SAIFEN para iPhone.</Text>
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
            <View style={[styles.row, styles.settingRow]}>
                <Text style={styles.setting}>Aprender em segundo plano</Text>
                <Switch hitSlop={8} accessibilityLabel="Aprender em segundo plano" value={!!recording}
                    disabled={saving || !remember || paused || history.status === "requesting"}
                    trackColor={switchColors} onValueChange={request} />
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
                    <Text accessibilityRole="header" style={[styles.headline, result?.status === "atypical" && { color: colors.amber }]}>
                        {label(live)}
                    </Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={retry ? "Tentar medir o movimento de novo" : `${action} análise de movimento`} onPress={() => {
                        if (!retry && !paused) void motionHistory.setEnabled(false);
                        void motionMonitor.setEnabled(retry || paused);
                    }}
                        style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
                        <Ionicons name={retry ? "refresh" : paused ? "play" : "pause"} color={colors.crtGreen} size={16} />
                        <Text style={styles.action}>{action}</Text>
                    </Pressable>
                </View>
                {quality && trace ? <>
                    <View style={styles.chart} accessible accessibilityLabel={`Pico de variação da aceleração nos últimos quatro segundos, ${Math.max(...trace).toFixed(2)} m/s²`}>
                        {trace.map((peak, i) => (
                            <View key={i} style={[styles.bar, { height: Math.min(72, peak * 18) }]} />
                        ))}
                    </View>
                    <View style={styles.row}>
                        <Text style={[screenStyles.dim, { flexShrink: 1 }]}>Aceleração · últimos 4 s</Text>
                        <Text style={styles.value}>{quality.observed_hz.toFixed(1)} Hz</Text>
                    </View>
                    <Text style={styles.readout}>Variação · {quality.dynamic_accel_rms_m_s2 == null ? "sem leitura" : `${quality.dynamic_accel_rms_m_s2.toFixed(2)} m/s²`}</Text>
                    <Text style={styles.readout}>Giro · {quality.gyro_magnitude_rms_rad_s == null
                        ? "sem leitura" : `${quality.gyro_magnitude_rms_rad_s.toFixed(2)} rad/s · ${Math.round((quality.gyro_coverage ?? 0) * 100)}% de cobertura`}</Text>
                    {result && "score" in result && decisions && (
                        <Text style={screenStyles.dim}>Desvio {result.score.toFixed(2)} · limite 1,00{"\n"}
                            {decisions.expected} leituras habituais · {decisions.atypical} incomuns</Text>
                    )}
                </> : <Text style={screenStyles.body}>{paused ? "Análise automática pausada." : retry
                    ? "Confira o acesso aos sensores e tente novamente." : "Aguardando sinal do aparelho…"}</Text>}
            </View>
            <Text accessibilityRole="header" style={[screenStyles.title, styles.section]}>Seu padrão de uso</Text>
            <Progress title="Repouso" count={summary.still} />
            <Progress title="Em movimento" count={summary.moving} />
            <Text style={styles.note}>
                {Math.min(summary.still, summary.moving) < MIN_OBSERVATIONS
                    ? `Use o aparelho normalmente. A análise acumula ${REFERENCE_SECONDS} s de sinal válido em cada situação.`
                    : "A referência se atualiza durante o uso. Uma variação incomum não identifica quem está com o aparelho."}
            </Text>
            <Text accessibilityRole="header" style={[screenStyles.title, styles.section]}>Memória e privacidade</Text>
            <View style={[styles.row, styles.settingRow]}>
                <Text style={styles.setting}>{rememberLabel}</Text>
                <Switch hitSlop={8} value={summary.remember} disabled={summary.saving}
                    accessibilityLabel={rememberLabel}
                    trackColor={switchColors}
                    onValueChange={async (next) => {
                        if (!next) await motionHistory.setEnabled(false);
                        await calibration.setRemember(next);
                    }} />
            </View>
            <Text style={styles.note}>{summary.remember
                ? "A calibração fica só neste aparelho, em um resumo numérico protegido."
                : "A referência fica na memória até fechar o app. As leituras brutas são descartadas."}</Text>
            {summary.error && <Text accessibilityRole="alert" style={[styles.note, { color: colors.amber }]}>{summary.error}</Text>}
            <BackgroundMotion paused={paused} />
            <Pressable accessibilityRole="button" disabled={summary.saving} onPress={reset}
                accessibilityLabel="Apagar referência" accessibilityState={{ disabled: summary.saving }}
                style={({ pressed }) => [styles.erase, (pressed || summary.saving) && styles.pressed]}>
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
                <Text style={[styles.readout, controlText, { color: colors.danger }]}>Apagar referência</Text>
            </Pressable>
        </>
    );
}

const styles = StyleSheet.create({
    brand: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
    compact: { flexDirection: "column", alignItems: "flex-start", gap: 1 },
    wordmark: { flexDirection: "row", alignItems: "center", gap: 6 },
    symbol: { alignItems: "center", justifyContent: "center" },
    arrow: { position: "absolute", transform: [{ translateY: -1 }] },
    logo: { ...controlText, color: colors.amber, fontSize: 17, fontWeight: "700", letterSpacing: 1.2 },
    signal: { flexGrow: 1, flexShrink: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
    signalText: { ...controlText, fontSize: 12, letterSpacing: 0.15, flexShrink: 1 },
    panel: { gap: 10, padding: 16, borderWidth: 1, borderColor: colors.sensorLine, backgroundColor: colors.sensorPanel },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 24 },
    section: { marginTop: 12 },
    headline: { fontFamily: mono, color: colors.textPrimary, fontSize: 20, fontWeight: "700", flexShrink: 1 },
    readout: { fontFamily: mono, color: colors.textPrimary, fontSize: 14, lineHeight: 21, flexShrink: 1 },
    note: { fontFamily: mono, color: colors.textDim, fontSize: 14, lineHeight: 21 },
    value: { fontFamily: mono, color: colors.crtGreen, fontSize: 14, flexShrink: 1 },
    chart: { height: 78, flexDirection: "row", gap: 4, alignItems: "flex-end", borderBottomWidth: 1, borderColor: colors.sensorLine },
    bar: { flex: 1, backgroundColor: colors.crtGreen },
    progress: { gap: 7 },
    track: { height: 6, backgroundColor: colors.sensorLine },
    fill: { height: 6, backgroundColor: colors.crtGreen },
    settingRow: { minHeight: 44 },
    setting: { fontFamily: mono, flex: 1, color: colors.textPrimary, fontSize: 15 },
    background: { borderTopWidth: 1, borderColor: colors.sensorLine, paddingTop: 14, gap: 8 },
    control: {
        flexDirection: "row", gap: 5, alignItems: "center", minHeight: 44, maxWidth: "48%", paddingHorizontal: 8,
        borderWidth: 1, borderColor: colors.sensorLine,
    },
    action: { ...controlText, fontSize: 13, color: colors.crtGreen, flexShrink: 1 },
    erase: { flexDirection: "row", gap: 8, alignItems: "center", minHeight: 44 },
    pressed: { opacity: 0.65 },
});
