import Constants from "expo-constants";

// The local Expo manifest selects a separate namespace even on a shared device.
export const localDevelopment = Constants.expoConfig?.extra?.localDevelopment === true;

export function storageKey(key: string): string {
    return localDevelopment ? `dev.${key}` : key;
}
