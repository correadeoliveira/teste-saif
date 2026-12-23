const callbacks = new Map();

function respond(name, ...args) {
    return callbacks.get(name)?.(...args);
}

module.exports = {
    Accuracy: { Balanced: 3 },
    setMock(name, handler) { callbacks.set(name, handler); },
    resetMock() { callbacks.clear(); },
    requestForegroundPermissionsAsync: async () => respond("permission") ?? { status: "denied" },
    getForegroundPermissionsAsync: async () => respond("permission") ?? { granted: false },
    getBackgroundPermissionsAsync: async () => respond("background") ?? { granted: false },
    requestBackgroundPermissionsAsync: async () => respond("requestBackground") ?? { status: "denied" },
    hasStartedLocationUpdatesAsync: async () => respond("running") ?? false,
    startLocationUpdatesAsync: async () => respond("start"),
    stopLocationUpdatesAsync: async () => respond("stop"),
    getLastKnownPositionAsync: async (opts) => respond("cached", opts) ?? null,
    getCurrentPositionAsync: async () => respond("current"),
    isBackgroundLocationAvailableAsync: async () => respond("available") ?? false,
    watchPositionAsync: async (...args) => respond("watch", ...args),
};
