import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { isPublicArtifact } from './public-files.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// Metro starts with NODE_ENV=development, even when precompiling this document.
process.env.NODE_ENV = 'production';
const destination = path.join(root, 'mobile/.generated');
const layers = await readdir(path.join(root, 'shared/heatmaps'));
const files = ['shared/summary.json', 'shared/current_run.json', 'shared/heatmaps/heatmap_grid.json',
    ...layers.filter(name => name.startsWith('heatmap_points')).map(name => 'shared/heatmaps/' + name)];
const artifacts = {};
for (const file of files.filter(isPublicArtifact)) {
    artifacts['/' + file] = JSON.parse(await readFile(path.join(root, file), 'utf8'));
}
if (!artifacts['/shared/heatmaps/heatmap_points.json']?.points?.length) {
    throw new Error('O mapa móvel precisa do heatmap publicado em shared/heatmaps.');
}

// Ship the same React client in one local document. Neither localhost nor
// a remote JavaScript server is required at runtime.
const { output } = await build({
    root, configFile: false, publicDir: false, envDir: false, mode: 'saifen-mobile',
    logLevel: 'warn', plugins: [react(), tailwind()],
    define: { __SAIFEN_ARTIFACTS__: JSON.stringify(artifacts) },
    build: {
        write: false, assetsInlineLimit: Infinity, cssCodeSplit: false,
        rollupOptions: {
            input: path.join(root, 'src/main.tsx'),
            output: { inlineDynamicImports: true, format: 'iife' },
        },
    },
});
const script = output.find(item => item.type === 'chunk').code.replaceAll(/<\/script/gi, '<\\/script');
const css = output.find(item => item.fileName.endsWith('.css')).source;
const nativeStyles = await readFile(path.join(root, 'src/styles/mobile-map.css'), 'utf8');
const digest = createHash('sha256').update(script).digest('base64');
// A single signed inline script. Only deliberate walking requests can use fetch.
const policy = `default-src 'none'; script-src 'sha256-${digest}'; connect-src https://routing.openstreetmap.de; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: https://tile.openstreetmap.org; base-uri 'none'; form-action 'none'`;
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin"><style>${css}
html,body,#root{height:100%;margin:0}input,select,textarea{font-size:16px}
${nativeStyles}
</style></head><body><div id="root"></div><script>${script}</script></body></html>`;
await mkdir(destination, { recursive: true });
const target = path.join(destination, 'map.json');
// The native zone monitor also needs the general slice on a first offline launch.
const payload = JSON.stringify({ html, general: artifacts['/shared/heatmaps/heatmap_points.json'] });
if (await readFile(target, 'utf8').catch(() => null) !== payload) await writeFile(target, payload);
