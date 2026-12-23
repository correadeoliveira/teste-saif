let expoGo = true;
module.exports = {
    isRunningInExpoGo: () => expoGo,
    setExpoGo(value) { expoGo = value; },
};
