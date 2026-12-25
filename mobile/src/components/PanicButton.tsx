import React, { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors } from "../theme/colors";
import { controlText } from "../theme/typography";
import { ActionButton, screenStyles } from "./Controls";
import type { CrimeType, PanicResult } from "../services/crimes";
import { reportPanic } from "../services/crimes";
import { getCurrent } from "../services/location";

const TYPES: CrimeType[] = ["outros", "furto", "roubo"];
const NAMES: Record<CrimeType, string> = { outros: "Outros", furto: "Furto", roubo: "Roubo" };

function describeResult(result: PanicResult): string {
    if (result.ok) {
        if (result.queued) return "Salvo neste aparelho. Envio ao SAIFEN pendente.";
        return "Relato registrado no SAIFEN.";
    }
    if (result.error === "gps") return "GPS indisponível ou impreciso. Confira a localização e tente novamente.";
    if (result.error === "storage") return "Falha ao salvar no aparelho. Verifique o espaço disponível.";
    return "O SAIFEN recusou o relato. Confira os dados e tente novamente.";
}

export function PanicButton() {
    const [open, setOpen] = useState(false);
    const [crimeType, setCrimeType] = useState<CrimeType>("outros");
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<PanicResult | null>(null);
    const sending = useRef(false);

    const onSend = async () => {
        if (sending.current) return;
        sending.current = true;
        setBusy(true);
        setResult(null);
        try {
            const coords = await getCurrent();
            if (!coords) {
                setResult({ ok: false, error: "gps" });
                return;
            }
            setResult(await reportPanic({ lat: coords.lat, lng: coords.lng, crimeType }));
        } finally {
            sending.current = false;
            setBusy(false);
        }
    };

    const close = () => {
        if (sending.current) return;
        setOpen(false);
        setResult(null);
        setCrimeType("outros");
    };

    return (
        <>
            <Pressable
                onPress={() => setOpen(true)}
                style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Pânico. Registrar ocorrência no SAIFEN"
                accessibilityHint="Abre um relato comunitário. Não aciona a polícia."
            >
                <View style={styles.alert}>
                    <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                    <Text maxFontSizeMultiplier={1.5} style={styles.alertLabel}>Pânico</Text>
                </View>
            </Pressable>

            <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
                <SafeAreaView style={styles.backdrop} edges={["top", "left", "right"]}>
                    <ScrollView style={styles.sheet} contentContainerStyle={styles.content}>
                        <Text accessibilityRole="header" style={[screenStyles.title, { color: colors.danger }]}>Relatar ocorrência</Text>
                        <Text style={screenStyles.body}>
                            Este relato não aciona a polícia nem registra um boletim oficial.
                        </Text>
                        {!result?.ok && <>
                            <Text style={[screenStyles.dim, { color: colors.amberDim }]}>
                                O SAIFEN recebe o tipo de ocorrência, o horário, a localização atual e um identificador deste aparelho.
                            </Text>
                            <View style={styles.types} accessibilityRole="radiogroup" accessibilityLabel="Tipo de ocorrência">
                                {TYPES.map((type) => (
                                    <Pressable
                                        key={type}
                                        accessibilityRole="radio"
                                        accessibilityState={{ checked: type === crimeType, disabled: busy }}
                                        accessibilityLabel={NAMES[type]}
                                        disabled={busy}
                                        onPress={() => setCrimeType(type)}
                                        style={({ pressed }) => [styles.choice, crimeType === type && styles.active,
                                            pressed && styles.pressed]}
                                    >
                                        {crimeType === type && <Ionicons name="checkmark" size={16} color={colors.amber} />}
                                        <Text style={[styles.name, crimeType === type && styles.selected]}>{NAMES[type]}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        </>}
                        {result && (
                            <Text accessibilityRole="alert" style={[screenStyles.body, { color: result.ok ? colors.crtGreen : colors.danger }]}>
                                {describeResult(result)}
                            </Text>
                        )}
                        {!result?.ok && <ActionButton
                            label={busy ? "Enviando…" : "Enviar ao SAIFEN"}
                            variant="map"
                            disabled={busy}
                            onPress={() => void onSend()}
                        />}
                        <ActionButton variant="mapSecondary" label={result?.ok ? "Fechar" : "Cancelar"} disabled={busy} onPress={close} />
                    </ScrollView>
                </SafeAreaView>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    trigger: { minHeight: 44, justifyContent: "center" },
    alert: {
        backgroundColor: colors.dangerSoft, flexDirection: "row", alignItems: "center", gap: 5,
        borderWidth: 1, borderColor: colors.danger, paddingVertical: 8, paddingHorizontal: 10,
    },
    alertLabel: { ...controlText, color: colors.danger, fontSize: 13, fontWeight: "700" },
    pressed: { opacity: 0.7 },
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.62)", justifyContent: "flex-end" },
    sheet: { flexGrow: 0, backgroundColor: colors.bg, borderTopWidth: 1, borderColor: colors.danger },
    content: { padding: 22, paddingBottom: 44, gap: 14 },
    types: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 6 },
    choice: {
        flexDirection: "row", flexGrow: 1, alignItems: "center", justifyContent: "center",
        gap: 4, padding: 9, minHeight: 46, borderWidth: 1, borderColor: colors.line,
    },
    active: { borderColor: colors.amber, backgroundColor: colors.amberSoft },
    name: { ...controlText, color: colors.amberDim, fontSize: 14 },
    selected: { color: colors.amber, fontWeight: "700" },
});
