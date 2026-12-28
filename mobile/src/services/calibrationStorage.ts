import * as SecureStore from "expo-secure-store";
import type { CalibrationStorage } from "./calibration";
import { storageKey } from "./development";

const KEY = storageKey("saifen.motion.summary.v1");
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const calibrationStorage: CalibrationStorage = {
    read: () => SecureStore.getItemAsync(KEY, options),
    put: (value) => SecureStore.setItemAsync(KEY, value, options),
    // Overwrite the summary with only an opt-out flag, including across restarts.
    disable: () => SecureStore.setItemAsync(KEY, "off", options),
};
