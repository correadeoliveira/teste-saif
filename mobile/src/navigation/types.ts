import type { CompositeNavigationProp, NavigatorScreenParams } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import type { PersonalResult } from "../services/motionReference";
import type { MotionResult } from "../services/motion";

export type SensorsStackParamList = {
    SensorsHome: undefined;
    SensorTest: undefined;
    Collecting: undefined;
    Verification: undefined;
    Result: { result: MotionResult; simulated: true } | { result: PersonalResult; simulated: false };
    Debug: undefined;
};

export type RootTabParamList = {
    Map: { section: "mapa" | "pontos" | "stats" } | undefined;
    Sensors: NavigatorScreenParams<SensorsStackParamList> | undefined;
};

export type SensorsNav<Route extends keyof SensorsStackParamList> = CompositeNavigationProp<
    NativeStackNavigationProp<SensorsStackParamList, Route>,
    BottomTabNavigationProp<RootTabParamList>
>;
