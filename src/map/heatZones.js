// Same 340 m footprint and smoothstep falloff as the original CRT shader.
// All three ramps go from a translucent edge to a saturated core.
export const ZONE_RADIUS_M = 170;
export const RAMPS = {
    heat: ['#ffcb00', '#ffb000', '#ff7a1a', '#ff3c00'],
    flow: ['#009e64', '#00da85', '#00ff9f', '#72ff42'],
    luz: ['#5543ec', '#7666ff', '#ae99ff', '#eee1ff'],
};

export function zoneTone(weight, cuts) {
    if (weight >= cuts.p97) return 1;
    if (weight >= cuts.p90) return 0.66 + 0.34 * (weight - cuts.p90) / (cuts.p97 - cuts.p90);
    if (weight >= cuts.p70) return 0.33 + 0.33 * (weight - cuts.p70) / (cuts.p90 - cuts.p70);
    return 0.33 * Math.sqrt(Math.max(0, weight / cuts.p70));
}

const textures = new Map();
export function texture(theme) {
    if (textures.has(theme)) return textures.get(theme);
    const stops = RAMPS[theme].map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
    const colors = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
        const position = (stops.length - 1) * i / 255;
        const left = Math.min(stops.length - 2, Math.floor(position));
        for (let c = 0; c < 3; c++) {
            colors[i * 3 + c] = stops[left][c] + (stops[left + 1][c] - stops[left][c]) * (position - left);
        }
    }
    textures.set(theme, colors);
    return colors;
}

export function smooth(t) {
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

// Keep the continuous KDE through district zoom. Reveal the individual
// footprints gradually around the GPS zoom, reaching full detail at 16.
export function crimeZoneMix(zoom) {
    return smooth((zoom - 14) / (16 - 14));
}

export function shade(pixels, i, colors, tone, opacity) {
    const j = 3 * Math.round(255 * Math.min(1, Math.max(0, tone)));
    pixels[i] = colors[j];
    pixels[i + 1] = colors[j + 1];
    pixels[i + 2] = colors[j + 2];
    pixels[i + 3] = 255 * opacity;
}

// Accumulate energy before colouring. Overlapping measurements form a single
// contour. For incident samples the KDE already encodes local density, so
// neighbours can join the same outline but never amplify a low band to red.
export function paintZones(pixels, width, height, spots, theme = 'heat') {
    const colors = texture(theme);
    const cover = new Float32Array(width * height);
    const peak = theme === 'luz' ? null : new Float32Array(cover.length);
    for (const { x, y, radius, tone } of spots) {
        if (!(tone > 0 && radius > 0)) continue;
        const left = Math.max(0, Math.floor(x - radius));
        const right = Math.min(width - 1, Math.ceil(x + radius));
        const top = Math.max(0, Math.floor(y - radius));
        const bottom = Math.min(height - 1, Math.ceil(y + radius));
        const inverse = 1 / (radius * radius);
        for (let row = top; row <= bottom; row++) {
            const dy2 = (row - y) ** 2;
            for (let col = left; col <= right; col++) {
                const d2 = (dy2 + (col - x) ** 2) * inverse;
                if (d2 >= 1) continue;
                const i = row * width + col;
                const falloff = 1 - d2 * (3 - 2 * Math.sqrt(d2));
                const strength = falloff * tone;
                cover[i] += strength;
                if (peak) peak[i] = Math.max(peak[i], strength);
            }
        }
    }
    for (let i = 0; i < cover.length; i++) {
        const v = cover[i];
        if (!v) continue;
        const value = peak ? peak[i] : 1 - Math.exp(-v);
        const alpha = theme === 'luz' ? 0.82 * smooth(v / 0.63) :
            theme === 'heat' ? smooth((v - 0.075) / 0.15) : smooth(v / 0.34);
        shade(pixels, 4 * i, colors, value, alpha);
    }
}
