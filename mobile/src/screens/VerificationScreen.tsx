import React from "react";
import { Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { CrtButton, screenStyles } from "../components/Crt";
import type { SensorsStackParamList } from "../navigation/types";
import { loadMotionModel } from "../services/modelLoader";

type Nav = NativeStackNavigationProp<SensorsStackParamList, "Verification">;

export function VerificationScreen() {
    const nav = useNavigation<Nav>();
    const model = loadMotionModel();
    return (
        <View style={screenStyles.root}>
            <Text style={screenStyles.title}>MOVIMENTO</Text>
            <Text style={screenStyles.body}>
                Capture 10 segundos de uso para comparar o movimento com a referência global.
            </Text>
            <Text style={screenStyles.dim}>
                {model?.evaluation_mode === "synthetic_demo" ? "Referência demonstrativa" :
                    model ? "Referência de uso habitual" : "Referência indisponível"}
            </Text>
            <CrtButton
                label="CONTINUAR" onPress={() => nav.navigate("Collecting")} disabled={!model}
            />
        </View>
    );
}
