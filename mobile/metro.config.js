const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

// Rebuild on Metro start/export, including after a new KDE publication.
execFileSync(process.execPath, [path.resolve(__dirname, "../tools/build-mobile-map.mjs")], {
    cwd: path.resolve(__dirname, ".."),
    stdio: "inherit",
});
module.exports = getDefaultConfig(__dirname);
