const items = new Map();
module.exports = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => { items.set(key, value); },
    deleteItemAsync: async (key) => { items.delete(key); },
};
