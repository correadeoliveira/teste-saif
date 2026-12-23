const scheduled = [];
let status = "granted";
module.exports = {
    scheduled,
    setStatus(value) { status = value; },
    getPermissionsAsync: async () => ({ status }),
    requestPermissionsAsync: async () => ({ status }),
    setNotificationHandler() {},
    scheduleNotificationAsync: async (request) => { scheduled.push(request); },
};
