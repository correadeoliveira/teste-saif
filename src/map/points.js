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
