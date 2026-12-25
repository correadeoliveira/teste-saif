import React from "react";
import { Text } from "react-native";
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
import { controlText } from "../theme/typography";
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
        primary: colors.amber,
        text: colors.textPrimary,
        border: colors.line,
    },
};

const stackScreenOptions = {
    headerStyle: { backgroundColor: colors.sensorBg },
    headerTintColor: colors.crtGreen,
    headerTitle: ({ children }: { children: string }) => (
        <Text accessibilityRole="header" style={{ ...controlText, color: colors.crtGreen, fontSize: 17 }}>{children}</Text>
    ),
    contentStyle: { backgroundColor: colors.sensorBg },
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
                    options={{ tabBarLabel: "Sensores" }}
                />
            </Tab.Navigator>
        </NavigationContainer>
    );
}
