import { queryLighting } from '../../shared/web/lighting.js';
import { riskCuts } from '../../shared/web/risk.js';
import { indexZones, observation, pedestrianSites, zoneAt } from './walkingZones.js';
import { densityField } from './densityField.js';

// Local metric projection for the municipality of São Paulo. Distances shown
// to the user always come from the pedestrian router.
const NORTH = 110750;
const EAST = 102050;
const LAMP_RADIUS = 35;
const COUNT_RADIUS = 25;
const STEP = 20;
const MIN_COVERAGE = 0.85;
const distance = (a, b) => Math.hypot((b[0] - a[0]) * NORTH, (b[1] - a[1]) * EAST);

function segment(a, b) {
    const dx = (b[1] - a[1]) * EAST;
    const dy = (b[0] - a[0]) * NORTH;
    return { a, dx, dy, length: Math.hypot(dx, dy) };
}

function segments(path) {
    const parts = [];
    for (let i = 1; i < path.length; i++) {
        const part = segment(path[i - 1], path[i]);
        if (part.length > 0) parts.push(part);
    }
    return parts;
}

function offset(point, { a, dx, dy, length }) {
    const x = (point[1] - a[1]) * EAST;
    const y = (point[0] - a[0]) * NORTH;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (length * length)));
    return Math.hypot(x - t * dx, y - t * dy);
}

// Decode only the blocks crossed by this walk. The visual aggregation does
// not affect this check. Several luminaires at one site count once.
export function lampLookup(data) {
    const blocks = new Map();
    return point => {
        const south = Math.floor(point[0] * 500) / 500;
        const west = Math.floor(point[1] * 500) / 500;
        const key = south + ',' + west;
        if (!blocks.has(key)) {
            const { points } = queryLighting(data, {
                south: south - LAMP_RADIUS / NORTH, west: west - LAMP_RADIUS / EAST,
                north: south + 0.002 + LAMP_RADIUS / NORTH, east: west + 0.002 + LAMP_RADIUS / EAST,
            }, Number.MAX_SAFE_INTEGER);
            blocks.set(key, points);
        }
        return blocks.get(key).some(lamp => distance(point, lamp) <= LAMP_RADIUS);
    };
}

export function pedestrianLookup(survey) {
    const sites = pedestrianSites(survey);
    const { morningStart, eveningStart, durationMinutes } = survey.meta;
    const axes = sites.flatMap(site => site.axes.flatMap(line =>
        segments(line).map(axis => ({ axis, site }))));
    return (point, direction, minutes) => {
        const slot = minutes >= morningStart && minutes < morningStart + durationMinutes ? 'morning' :
            minutes >= eveningStart && minutes < eveningStart + durationMinutes ? 'evening' : null;
        if (!slot) return null;
        let nearest = COUNT_RADIUS;
        let observed = null;
        for (const { axis, site } of axes) {
            // A crossing, parallel street or imprecise point must not inherit
            // a whole district's pedestrian count. Only the surveyed axis and shift.
            if (Math.abs(axis.dx * direction.dx + axis.dy * direction.dy) <
                0.82 * axis.length * direction.length) continue;
            const lateral = offset(point, axis);
            if (lateral > nearest) continue;
            if (!Number.isFinite(site[slot])) continue;
            nearest = lateral;
            observed = site[slot] * 60 / durationMinutes;
        }
        return observed;
    };
}

export function routeContext({ grid, general, lights, survey, stops, zones }) {
    const cuts = riskCuts(general.points);
    const density = densityField(grid, general);
    const index = zones && indexZones(zones);
    return {
        density, high: cuts.p90, lamp: lampLookup(lights), passages: pedestrianLookup(survey),
        // Zone-wide trip ends are context only, never a street-safety bonus.
        activity: index && ((point, minute) => observation(zoneAt(index, ...point),
            1 + Math.floor(minute / 360))?.density),
        stops: stops.points, year: survey.meta.year, lightDate: lights.meta.date,
        from: grid.meta.date_range.min, to: grid.meta.date_range.max,
    };
}

// A preference heuristic, not a crime probability. Integrate cost per metre,
// including the extra distance of a detour. Missing crime data never gives a
// lower cost. Positive evidence is required for the lighting and footfall bonuses.
function localCost(weight, lamp, passages, minute) {
    const level = weight === null ? 1 : Math.log1p(30 * weight) / Math.log(31);
    const lightBenefit = (minute >= 1080 || minute < 360) ? 0.18 : 0.07;
    const flowBenefit = passages === null ? 0 : 0.06 * Math.min(1, passages / 1500);
    return 0.28 + 0.72 * level - (lamp ? lightBenefit : 0) - flowBenefit;
}

export function assessWalk(walk, context, departure) {
    const parts = segments(walk.path);
    const length = parts.reduce((sum, p) => sum + p.length, 0);
    if (!length) throw new Error('Trajeto sem extensão.');
    let travelled = 0, cost = 0, covered = 0, high = 0, lit = 0, observed = 0, flow = 0;
    let densitySum = 0, activitySum = 0, activityLength = 0;
    for (const part of parts) {
        const n = Math.ceil(part.length / STEP);
        const span = part.length / n;
        for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const point = [part.a[0] + t * part.dy / NORTH, part.a[1] + t * part.dx / EAST];
            const minute = (departure + (travelled + span / 2) / length * walk.seconds / 60) % 1440;
            const weight = context.density(...point);
            const lamp = context.lamp(point);
            const passages = context.passages(point, part, minute);
            const activity = context.activity?.(point, minute);
            if (activity != null) {
                activitySum += span * activity;
                activityLength += span;
            }
            if (weight !== null) {
                covered += span;
                densitySum += weight * span;
                if (weight >= context.high) high += span;
            }
            if (lamp) lit += span;
            if (passages !== null) {
                observed += span;
                flow += passages * span;
            }
            cost += localCost(weight, lamp, passages, minute) * span;
            travelled += span;
        }
    }
    return { ...walk, cost: cost / length * walk.meters, coverage: covered / length,
        highMeters: high / length * walk.meters, lighting: lit / length,
        activity: activityLength ? activitySum / activityLength : null,
        activityCoverage: activityLength / length,
        meanDensity: covered ? densitySum / covered : null,
        flowMeters: observed / length * walk.meters, passages: observed ? flow / observed : null };
}

function diverges(path, other) {
    const parts = segments(other);
    const line = segments(path);
    const length = line.reduce((sum, part) => sum + part.length, 0);
    const step = Math.max(STEP, length / 600);
    let position = 0;
    for (const { a, dx, dy, length: span } of line) {
        while (position < span) {
            const point = [a[0] + position / span * dy / NORTH, a[1] + position / span * dx / EAST];
            if (parts.every(part => offset(point, part) > 35)) return true;
            position += step;
        }
        position -= span;
    }
    return false;
}

export function distinctWalk(walk, other) {
    // Both directions matter. A dead-end spur added to the same route is
    // not a meaningful alternative, nor is a denser encoding of the same line.
    return diverges(walk.path, other.path) && diverges(other.path, walk.path);
}

export function compareWalks(walks, context, departure) {
    const ordered = [...walks].sort((a, b) => a.meters - b.meters);
    const shortest = ordered[0];
    const limit = shortest.meters + Math.min(900, shortest.meters * 0.35);
    const options = [];
    for (const walk of ordered) {
        if (walk.meters > limit || options.some(other => !distinctWalk(walk, other))) continue;
        options.push(context ? assessWalk(walk, context, departure) : walk);
    }
    const enough = context && options.every(option => option.coverage >= MIN_COVERAGE);
    const best = enough ? options.reduce((a, b) => a.cost <= b.cost ? a : b) : options[0];
    // In a near tie keep the shorter path, without claiming a safety advantage.
    const recommended = enough && best.cost < options[0].cost * 0.98 ? options.indexOf(best) : 0;
    const reason = !context ? 'unavailable' : !enough ? 'coverage' :
        options.length < 2 ? 'single' : recommended ? 'lower' :
            options.slice(1).every(o => o.cost > best.cost * 1.02) ? 'shortest' : 'tie';
    const sources = context && { year: context.year, lightDate: context.lightDate,
        from: context.from, to: context.to };
    return { options, recommended, reason, departure, sources };
}

// A registered stop on another street is a *via*, never an assumed walkable
// segment. Only a complete second response from the foot router may be drawn.
export function chooseVia(walk, context, departure) {
    if (walk.meters < 250 || walk.meters > 12000) return null;
    const start = walk.path[0], end = walk.path.at(-1);
    const parts = segments(walk.path);
    const side = Math.min(340, walk.meters * 0.21);
    const minSide = Math.max(35, side * 0.3);
    const latitudes = walk.path.map(p => p[0]), longitudes = walk.path.map(p => p[1]);
    const south = Math.min(...latitudes) - side / NORTH, north = Math.max(...latitudes) + side / NORTH;
    const west = Math.min(...longitudes) - side / EAST, east = Math.max(...longitudes) + side / EAST;
    let candidate = null, best = Infinity;
    for (const point of context.stops) {
        const [lat, lng] = point;
        if (lat < south || lat > north || lng < west || lng > east) continue;
        const a = distance(start, point), b = distance(end, point);
        if (Math.min(a, b) < walk.meters * 0.2 || a + b > walk.meters * 1.2) continue;
        let gap = Infinity;
        for (const part of parts) {
            gap = Math.min(gap, offset(point, part));
            if (gap < minSide) break;
        }
        if (gap < minSide || gap > side) continue;
        const weight = context.density(lat, lng);
        if (weight === null) continue;
        const minute = (departure + walk.seconds * a / (a + b) / 60) % 1440;
        const passages = context.passages(point, segment(start, end), minute);
        const cost = localCost(weight, context.lamp(point), passages, minute) +
            0.2 * Math.abs(a - b) / walk.meters + 0.12 * gap / side;
        if (cost < best) {
            candidate = { lat, lng };
            best = cost;
        }
    }
    return candidate;
}
