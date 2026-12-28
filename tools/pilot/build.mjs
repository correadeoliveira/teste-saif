import { readFile, mkdir, writeFile, rename, mkdtemp } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";

const root = fileURLToPath(new URL("../../src/pilot", import.meta.url));
const local = {
  local: true, google: true, apple: true,
  config: { apiKey: "demo-saifen", projectId: "demo-saifen", appId: "demo-saifen", authDomain: "127.0.0.1" },
};
function remote(input) {
  const { projectId, apiKey, appId, apple, google } = input;
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || projectId.startsWith("demo-")
      || !/^AIza[\w-]{35}$/.test(apiKey) || !/^1:\d+:web:[a-f0-9]+$/.test(appId)
      || apple !== false || typeof google !== "boolean"
      || Object.keys(input).length !== 5) throw Error("Configuração pública inválida");
  return { local: false, apple, google, config: { apiKey, projectId, appId, authDomain: projectId + ".firebaseapp.com" } };
}
const [mode = "test", target, configFile] = process.argv.slice(2);
if (!["test", "serve", "candidate"].includes(mode)) throw Error("Modo inválido");
if ((mode === "candidate") !== Boolean(configFile)) throw Error("Confira o arquivo de configuração pública");
const pilot = configFile ? remote(JSON.parse(await readFile(configFile, "utf8"))) : local;
const destination = resolve(target || "tools/pilot/dist/" + mode);
const host = "https://" + pilot.config.authDomain;
const api = pilot.local ? "http://127.0.0.1:18080 http://127.0.0.1:19099"
  : "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com";
const headers = {
  "Content-Security-Policy": [
    "default-src 'none'", "script-src 'self' https://apis.google.com",
    "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self' " + api,
    "frame-src " + (pilot.local ? "http://127.0.0.1:19099" : host),
    "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
  ].join("; "),
  "Permissions-Policy": "geolocation=(), camera=(), microphone=(), accelerometer=(self), gyroscope=(self)",
  "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups", "Cache-Control": "no-cache",
};

// Only these reviewed GeoSampa snapshots belong in this distribution.
// Source changes require review of the license, attributes and intended provenance.
const approved = new Map([
  ["districts.json", "a5f7ecee25e027329e1467cb2085112d532c7ae2acde3603b807fcbc6cfa9f39"],
  ["support.json", "3fad0974d63a56a0d5438f96d353fe02fd48e69d85d8821600b051e37a90f83a"],
].map(([name, hash]) => [resolve(root, "../../shared/mobility", name), hash]));
const restrictInputs = {
  name: "pilot-inputs",
  enforce: "pre",
  async load(id) {
    if (!id.startsWith(resolve(root, "../..") + "/") || id.includes("/node_modules/")) return;
    const path = id.slice(resolve(root, "../..").length + 1);
    if (!/^(data|supabase|shared|pipeline)\//.test(path)) return;
    const hash = approved.get(id);
    if (!hash) throw Error("Fonte não autorizada no piloto");
    const bytes = await readFile(id);
    if (createHash("sha256").update(bytes).digest("hex") !== hash) throw Error("Revisar dados do GeoSampa");
    return bytes.toString();
  },
};
const options = { root, configFile: false, envDir: false, publicDir: false, envPrefix: "SAIFEN_NO_ENV_" };
const result = await build({
  ...options, plugins: [restrictInputs, react()], define: { __PILOT__: JSON.stringify(pilot) },
  css: { postcss: { plugins: [] } },
  build: { write: false, sourcemap: false, modulePreload: false, rollupOptions: { output: { manualChunks(id) {
    if (id.includes("/node_modules/@firebase/")) return "firebase";
  } } } },
});
const files = new Map();
for (const entry of result.output) {
  const { fileName } = entry;
  if (!/^(index\.html|assets\/[A-Za-z0-9_-]+\.(js|css|woff2))$/.test(fileName)) throw Error("Saída inesperada");
  const bytes = Buffer.from(entry.type === "chunk" ? entry.code : entry.source);
  if (/heatmap_points|nearest_m|routing\.openstreetmap|__SAIFEN_SUPABASE|PRIVATE KEY|sourceMappingURL/.test(bytes.toString())
    || (!pilot.local && bytes.includes("demo-saifen"))) throw Error("Conteúdo fora do contrato");
  files.set(fileName, bytes);
}
const total = [...files.values()].reduce((size, file) => size + file.length, 0);
if (!files.has("index.html") || files.size > 12 || total > 1_500_000) throw Error("Orçamento excedido");
await mkdir(dirname(destination), { recursive: true });
const stage = await mkdtemp(join(dirname(destination), ".stage-"));
await mkdir(join(stage, "public/assets"), { recursive: true });
for (const [path, bytes] of files) await writeFile(join(stage, "public", path), bytes);
if (!pilot.local) {
  const rules = await readFile(new URL("./firestore.rules", import.meta.url));
  await writeFile(join(stage, "firestore.rules"), rules);
  await writeFile(join(stage, "firebase.json"), JSON.stringify({
    firestore: { rules: "firestore.rules" },
    hosting: { public: "public", headers: [{ source: "**", headers:
      Object.entries(headers).map(([key, value]) => ({ key, value })) }] },
  }, null, 2));
}
const paths = [...files.keys()].map(path => "public/" + path);
if (!pilot.local) paths.push("firebase.json", "firestore.rules");
const manifest = [];
for (const path of paths.sort()) {
  const hash = createHash("sha256").update(await readFile(join(stage, path))).digest("hex");
  manifest.push(hash + "  " + path);
}
await writeFile(join(stage, "SHA256SUMS"), manifest.join("\n") + "\n");
await rename(stage, destination);
console.log(JSON.stringify({ mode, bytes: total, files: files.size }));
if (mode === "serve") {
  const server = await preview({ ...options, build: { outDir: join(destination, "public") },
    preview: { headers, port: 18421, strictPort: true, host: "127.0.0.1" } });
  server.printUrls();
}
