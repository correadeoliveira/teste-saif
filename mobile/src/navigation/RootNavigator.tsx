import React from "react";
import { NavigationBar } from "./NavigationBar";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { CollectingScreen } from "../screens/CollectingScreen";
import { DebugScreen } from "../screens/DebugScreen";
import { HomeScreen } from "../screens/HomeScreen";
import { ExploreScreen } from "../screens/ExploreScreen";
import { ResultScreen } from "../screens/ResultScreen";
import { SensorTestScreen } from "../screens/SensorTestScreen";
import { VerificationScreen } from "../screens/VerificationScreen";
import { colors } from "../theme/colors";
import type { RootTabParamList, SensorsStackParamList } from "./types";

export type { RootTabParamList, SensorsStackParamList } from "./types";

const Tab = createBottomTabNavigator<RootTabParamList>();
const SensorsStack = createNativeStackNavigator<SensorsStackParamList>();

const navTheme = {
    ...DarkTheme,
    colors: {
        ...DarkTheme.colors,
        background: colors.bg,
        card: colors.bgSoft,
        primary: colors.crtGreen,
        text: colors.textPrimary,
        border: colors.accentDim,
    },
};

const stackScreenOptions = {
    headerStyle: { backgroundColor: colors.bg },
    headerTintColor: colors.crtGreen,
    headerTitleStyle: { fontFamily: "monospace" as const },
    contentStyle: { backgroundColor: colors.bg },
};

function SensorsNavigator() {
    return (
        <SensorsStack.Navigator initialRouteName="SensorsHome" screenOptions={stackScreenOptions}>
            <SensorsStack.Screen
                name="SensorsHome"
                component={HomeScreen}
                options={{ title: "Sensores" }}
            />
            <SensorsStack.Screen
                name="SensorTest"
                component={SensorTestScreen}
                options={{ title: "Gravações" }}
            />
            <SensorsStack.Screen
                name="Collecting" component={CollectingScreen} options={{ title: "Captura" }}
            />
            <SensorsStack.Screen
                name="Verification" component={VerificationScreen} options={{ title: "Movimento" }}
            />
            <SensorsStack.Screen name="Result" component={ResultScreen} options={{ title: "Resultado" }} />
            <SensorsStack.Screen name="Debug" component={DebugScreen} options={{ title: "Diagnóstico" }} />
        </SensorsStack.Navigator>
    );
}

export function RootNavigator() {
    return (
        <NavigationContainer theme={navTheme}>
            <Tab.Navigator
                initialRouteName="Map"
                screenOptions={{ headerShown: false }}
                tabBar={(props) => <NavigationBar {...props} />}
            >
                <Tab.Screen name="Map" component={ExploreScreen} />
                <Tab.Screen
                    name="Sensors"
                    component={SensorsNavigator}
                    options={{ tabBarLabel: "SENSORES" }}
                />
            </Tab.Navigator>
        </NavigationContainer>
    );
}
