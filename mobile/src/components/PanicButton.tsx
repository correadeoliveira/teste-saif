import React, { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors } from "../theme/colors";
import { CrtButton } from "./Crt";
import type { CrimeType, PanicResult } from "../services/crimes";
import { reportPanic } from "../services/crimes";
import { getCurrent } from "../services/location";

const TYPES: CrimeType[] = ["outros", "furto", "roubo"];

function describeResult(result: PanicResult): string {
    if (result.ok) {
        if (result.queued) return "Salvo neste aparelho. Envio ao SAIFEN pendente.";
        return "Relato registrado no SAIFEN.";
    }
    if (result.error === "gps") return "GPS indisponível ou impreciso. Confira a localização e tente novamente.";
    if (result.error === "storage") return "Falha ao salvar no aparelho. Verifique o espaço disponível.";
    return "O SAIFEN recusou o relato. Confira os dados e tente novamente.";
}

export function PanicButton({ inline = false }: { inline?: boolean }) {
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
                style={({ pressed }) => [styles.fab, inline && styles.inline, pressed && styles.fabPressed]}
                accessibilityLabel="Registrar ocorrência no SAIFEN"
            >
                <Text style={styles.fabText}>PÂNICO</Text>
            </Pressable>

            <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
                <View style={styles.backdrop}>
                    <ScrollView style={styles.sheet} contentContainerStyle={styles.content}>
                        <Text style={styles.title}>RELATO COMUNITÁRIO</Text>
                        <Text style={styles.body}>
                            O SAIFEN recebe o tipo de ocorrência e sua localização atual. Este relato não aciona a polícia nem registra um boletim oficial.
                        </Text>
                        <View style={styles.types}>
                            {TYPES.map((t) => (
                                <Pressable
                                    key={t}
                                    disabled={busy || result?.ok}
                                    onPress={() => setCrimeType(t)}
                                    style={[styles.chip, crimeType === t && styles.chipOn]}
                                >
                                    <Text style={[styles.chipText, crimeType === t && styles.chipTextOn]}>
                                        {t.toUpperCase()}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                        {result ? (
                            <Text style={[styles.body, { color: result.ok ? colors.crtGreen : colors.danger }]}>
                                {describeResult(result)}
                            </Text>
                        ) : null}
                        <CrtButton
                            label={busy ? "ENVIANDO…" : "ENVIAR AO SAIFEN"}
                            danger
                            disabled={busy || result?.ok === true}
                            onPress={() => void onSend()}
                        />
                        <CrtButton label={result?.ok ? "FECHAR" : "CANCELAR"} disabled={busy} onPress={close} />
                    </ScrollView>
                </View>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    fab: {
        position: "absolute",
        right: 16,
        bottom: 16,
        borderWidth: 1,
        borderColor: colors.danger,
        backgroundColor: "rgba(0,0,0,0.82)",
        paddingVertical: 14,
        paddingHorizontal: 16,
        minWidth: 96,
        alignItems: "center",
    },
    inline: { position: "relative", right: 0, bottom: 0 },
    fabPressed: { backgroundColor: "rgba(255,84,84,0.18)" },
    fabText: {
        color: colors.danger,
        fontFamily: "monospace",
        letterSpacing: 2,
        fontSize: 13,
    },
    backdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.72)",
        justifyContent: "flex-end",
        padding: 16,
    },
    sheet: {
        flexGrow: 0,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.danger,
    },
    content: {
        padding: 16,
        gap: 10,
    },
    title: {
        color: colors.danger,
        fontFamily: "monospace",
        fontSize: 14,
        letterSpacing: 2,
    },
    body: {
        color: colors.textPrimary,
        fontFamily: "monospace",
        fontSize: 12,
        lineHeight: 18,
    },
    types: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
        borderWidth: 1,
        borderColor: colors.accentDim,
        paddingVertical: 6,
        paddingHorizontal: 10,
    },
    chipOn: { borderColor: colors.crtGreen, backgroundColor: "rgba(0,255,159,0.12)" },
    chipText: { color: colors.textDim, fontFamily: "monospace", fontSize: 11 },
    chipTextOn: { color: colors.crtGreen },
});
