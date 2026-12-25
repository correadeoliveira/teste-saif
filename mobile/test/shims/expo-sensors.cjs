function sensor() {
    const listeners = new Set();
    return {
        listeners,
        isAvailableAsync: async () => true,
        emit: (sample) => listeners.forEach((fn) => fn(sample)),
        setUpdateInterval() {},
        addListener(fn) {
            listeners.add(fn);
            return { remove: () => listeners.delete(fn) };
        },
    };
}
module.exports = { Accelerometer: sensor(), Gyroscope: sensor() };
