// Aceita decimais com ponto ou vírgula e rejeita campos vazios e sufixos.
export function parsePoint(name, latitude, longitude) {
    const decimal = (text) => /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text.trim())
        ? Number(text.trim().replace(',', '.')) : NaN;
    const lat = decimal(latitude);
    const lng = decimal(longitude);
    if (!name.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)
        || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { name: name.trim(), lat, lng };
}

// Leaflet interpreta os conteúdos de divIcon e bindPopup como HTML.
export function markerText(name) {
    return name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// Ray casting para navegação visual. O recorte analítico exato é feito na CLI.
export function insideRing(lat, lng, ring) {
    let inside = false;
    for (let i = 1; i < ring.length; i++) {
        const [y, x] = ring[i - 1];
        const [nextY, nextX] = ring[i];
        if ((y > lat) !== (nextY > lat) && lng < x + (lat - y) * (nextX - x) / (nextY - y)) {
            inside = !inside;
        }
    }
    return inside;
}
