// Development only. Use installed tools and the full app, never the Hosting package.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const command = process.argv[2];
if (!['web', 'iphone', 'check', 'ui'].includes(command)) throw Error('Comando local inválido');
const host = '127.0.0.1';
const port = 5174;

if (command !== 'check') {
    const branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim();
    if (branch !== 'develop') {
        console.error('Este comando usa a branch develop. Confira git status antes de trocar de branch.');
        process.exit(1);
    }
}

// Do not inherit deployment or public backend settings in the local clients.
for (const name of Object.keys(process.env)) {
    if (/^(VITE_|EXPO_PUBLIC_|SUPABASE_|FIREBASE_|GOOGLE_APPLICATION_CREDENTIALS$|SAIFEN_)/.test(name)) {
        delete process.env[name];
    }
}
process.env.EXPO_NO_DOTENV = '1';
process.env.EXPO_NO_TELEMETRY = '1';

function run(args, cwd = root) {
    execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
}

if (command === 'iphone') {
    // Expo's offline mode advertises Metro on the LAN, without an Expo login or tunnel.
    process.env.SAIFEN_LOCAL_DEV = '1';
    console.log('SAIFEN Dev · Expo Go na rede local. Use apenas em Wi-Fi de confiança.');
    run(['node_modules/expo/bin/cli', 'start', '--go', '--offline', '--port', '8083'], 'mobile');
} else if (command === 'ui') {
    const address = `http://${host}:${port}/`;
    const page = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(3000) })
        .then(response => response.text()).catch(() => '');
    if (!page.includes('<title>[DEV]') || !page.includes('/src/main.tsx')) {
        console.error('Abra o app completo com npm run dev:local em outro terminal primeiro.');
        process.exit(1);
    }
    const python = existsSync('.venv/bin/python') ? '.venv/bin/python' : 'python3';
    execFileSync(python, ['web/test/smoke.py', '--develop', address], { stdio: 'inherit' });
    run(['tools/build-mobile-map.mjs']);
    execFileSync(python, ['web/test/embedded_map.py'], { stdio: 'inherit' });
} else {
    const { build, createServer } = await import('vite');
    const options = {
        mode: 'saifen-dev',
        envDir: false,
        envPrefix: [],
        cacheDir: 'node_modules/.vite-saifen-dev',
        plugins: [{
            name: 'saifen-dev-title',
            transformIndexHtml: html => html.replace('<title>', '<title>[DEV] '),
        }],
    };
    if (command === 'web') {
        const server = await createServer({
            ...options,
            server: { host, port, strictPort: true },
        });
        await server.listen();
        console.log('SAIFEN · develop · app completo · atualizações locais');
        server.printUrls();
    } else {
        run(['tools/check-web-imports.mjs']);
        run([process.env.npm_execpath, 'test']);
        run([process.env.npm_execpath, '--prefix', 'mobile', 'run', 'typecheck']);
        run([process.env.npm_execpath, '--prefix', 'mobile', 'test']);
        await build({ ...options, build: { outDir: 'build/saifen-development' } });
        console.log('Validação local concluída. Nenhuma publicação foi executada.');
    }
}
