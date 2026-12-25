const endpoint = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
const validPoint = ([lng, lat]) => Number.isFinite(lng) && Math.abs(lng) <= 180 &&
    Number.isFinite(lat) && Math.abs(lat) <= 90;
const validMetric = n => Number.isFinite(n) && n > 0;

export function walkingUrl(start, end, via = null) {
    const coordinates = (via ? [start, via, end] : [start, end]).map(({ lat, lng }) => {
        if (!validPoint([lng, lat])) throw new Error('Coordenadas inválidas.');
        return lng.toFixed(5) + ',' + lat.toFixed(5);
    });
    if (new Set(coordinates).size !== coordinates.length) throw new Error('Escolha pontos diferentes.');
    const options = via ? '100;40;100&alternatives=false&continue_straight=true' : '100;100&alternatives=2';
    return endpoint + coordinates.join(';') +
        '?overview=full&geometries=geojson&steps=true&radiuses=' + options + '&generate_hints=false';
}

function parseWalk(route, legCount) {
    const path = route?.geometry?.coordinates;
    if (route?.geometry?.type !== 'LineString' || !Array.isArray(path) || path.length < 2 ||
        !path.every(p => Array.isArray(p) && validPoint(p)) ||
        !validMetric(route.distance) || !validMetric(route.duration) ||
        !Array.isArray(route.legs) || route.legs.length !== legCount ||
        !route.legs.every(leg => Array.isArray(leg?.steps) && leg.steps.length &&
            leg.steps.every(step => step?.mode === 'walking'))) return null;
    const steps = route.legs.flatMap(leg => leg.steps);
    return {
        path: path.map(([lng, lat]) => [lat, lng]),
        meters: route.distance, seconds: route.duration, minutes: Math.ceil(route.duration / 60),
        streets: steps.filter((s, i) => typeof s.name === 'string' && s.name &&
            s.distance > 0 && s.name !== steps[i - 1]?.name).map(s => s.name),
    };
}

export function readWalks(data, legCount = 1) {
    if (['NoRoute', 'NoSegment'].includes(data?.code)) {
        throw new Error('Sem caminho a pé. Tente pontos mais próximos das ruas.');
    }
    const walks = data?.code === 'Ok' && Array.isArray(data.routes)
        ? data.routes.slice(0, 3).map(route => parseWalk(route, legCount)).filter(Boolean) : [];
    if (!walks.length) throw new Error('O serviço não retornou uma rota a pé válida.');
    return walks;
}

// Keep the user's markers at the requested locations. The OSRM geometry
// starts and ends at snapped positions, without the unknown access segment.
export function checkEndpoints(walks, start, end) {
    const gap = (p, [lat, lng]) => Math.hypot((lat - p.lat) * 110750, (lng - p.lng) * 102050);
    const checked = walks.map(walk => ({ ...walk,
        startGap: Math.round(gap(start, walk.path[0])),
        endGap: Math.round(gap(end, walk.path.at(-1))),
    })).filter(walk => walk.startGap <= 101 && walk.endGap <= 101);
    if (!checked.length) throw new Error('Percurso distante dos pontos marcados. Escolha pontos mais próximos da rua.');
    return checked;
}

// One call per second per client, including retries and optional via requests.
let nextRequest = 0;
function pause(ms, signal) {
    return new Promise((resolve, reject) => {
        const abort = () => {
            clearTimeout(timer);
            reject(new Error('Consulta cancelada.'));
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
        }, ms);
        signal.addEventListener('abort', abort, { once: true });
    });
}

export async function requestWalks(start, end, signal, via = null) {
    const url = walkingUrl(start, end, via);
    while (!signal.aborted && Date.now() < nextRequest) await pause(nextRequest - Date.now(), signal);
    if (signal.aborted) throw new Error('Consulta cancelada.');
    nextRequest = Date.now() + 1050;
    const response = await fetch(url, { signal, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (response.status === 429) throw new Error('Serviço ocupado. Tente novamente mais tarde.');
    if (!response.ok && response.status !== 400) throw new Error('Serviço de rotas indisponível.');
    return checkEndpoints(readWalks(await response.json(), via ? 2 : 1), start, end);
}
