const store = new Map();

function getItem(key) {
    return Promise.resolve(store.has(key) ? store.get(key) : null);
}
function setItem(key, value) {
    store.set(key, value);
    return Promise.resolve();
}
function removeItem(key) {
    store.delete(key);
    return Promise.resolve();
}
function clear() {
    store.clear();
    return Promise.resolve();
}
function resetMemory() {
    store.clear();
}

const asyncStorage = { getItem, setItem, removeItem, clear, resetMemory };

let rpcHandler = async () => ({ data: null, error: { message: "rpc not mocked" } });

function setRpcHandler(handler) {
    rpcHandler = handler;
}
function resetSupabaseMock() {
    rpcHandler = async () => ({ data: null, error: { message: "rpc not mocked" } });
}

module.exports = {
    store,
    asyncStorage,
    resetMemory,
    setRpcHandler,
    resetSupabaseMock,
    rpc: (fn, args) => rpcHandler(fn, args),
};
