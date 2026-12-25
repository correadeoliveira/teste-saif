import { chooseVia, compareWalks } from './routeExposure.js';
import { requestWalks } from './walkingRoute.js';

const timeInSP = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Sao_Paulo',
});

export function departureMinute(value, now = new Date()) {
    const [h, m] = (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : timeInSP.format(now)).split(':');
    return Number(h) * 60 + Number(m);
}

async function contextOrNull(load, signal) {
    if (signal.aborted) return null;
    let stop, timer;
    const deadline = new Promise(resolve => {
        stop = () => resolve(null);
        timer = setTimeout(stop, 6000);
        signal.addEventListener('abort', stop, { once: true });
    });
    try {
        return await Promise.race([Promise.resolve().then(load), deadline]);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
    }
}

export async function planWalk({ start, end, signal, departure, loadContext, request = requestWalks }) {
    const [walks, context] = await Promise.all([
        request(start, end, signal),
        contextOrNull(loadContext, signal),
    ]);
    if (signal.aborted) throw new Error('Consulta cancelada.');
    const initial = compareWalks(walks, context, departure);
    if (initial.reason !== 'single' || signal.aborted) return initial;
    const via = chooseVia(initial.options[0], context, departure);
    if (!via) return initial;

    // The provider frequently returns only one route. Try a single registered
    // waypoint. Retain the first real walk if that extra request fails.
    const extra = new AbortController();
    const cancel = () => extra.abort();
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 8500);
    try {
        const alternatives = await request(start, end, extra.signal, via);
        return compareWalks([initial.options[0], ...alternatives], context, departure);
    } catch (error) {
        if (signal.aborted) throw error;
        return initial;
    } finally {
        signal.removeEventListener('abort', cancel);
        clearTimeout(timer);
    }
}
