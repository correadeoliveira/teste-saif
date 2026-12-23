import type { CompositeNavigationProp, NavigatorScreenParams } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import type { MotionResult } from "../services/motion";

export type SensorsStackParamList = {
    SensorsHome: undefined;
    SensorTest: undefined;
    Collecting: undefined;
    Verification: undefined;
    Result: { result: MotionResult; simulated: boolean };
    Debug: undefined;
};

export type RootTabParamList = {
    Map: undefined;
    Sensors: NavigatorScreenParams<SensorsStackParamList> | undefined;
};

export type SensorsNav<Route extends keyof SensorsStackParamList> = CompositeNavigationProp<
    NativeStackNavigationProp<SensorsStackParamList, Route>,
    BottomTabNavigationProp<RootTabParamList>
>;
