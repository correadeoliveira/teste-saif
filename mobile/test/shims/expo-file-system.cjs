const files = new Map();
const directories = new Set();

module.exports = {
    cacheDirectory: "file:///tmp/saifen-cache/",
    documentDirectory: "file:///tmp/saifen-test/",
    EncodingType: { UTF8: "utf8" },
    getInfoAsync: async (path) => ({
        exists: files.has(path) || directories.has(path),
        isDirectory: directories.has(path),
        modificationTime: files.get(path)?.modificationTime,
    }),
    makeDirectoryAsync: async (path) => { directories.add(path); },
    deleteAsync: async (path) => { files.delete(path); },
    writeAsStringAsync: async (path, value) => {
        files.set(path, { value, modificationTime: Date.now() / 1000 });
    },
    readAsStringAsync: async (path) => files.get(path)?.value ?? "",
    moveAsync: async ({ from, to }) => {
        if (!files.has(from)) throw new Error("missing temporary file");
        files.set(to, files.get(from));
        files.delete(from);
    },
    readDirectoryAsync: async (dir) => [...files.keys()]
        .filter((path) => path.startsWith(dir))
        .map((path) => path.slice(dir.length)),
};
