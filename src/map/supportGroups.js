// At maximum zoom even a crowded terminal must open its list of stop codes.
export function expandBusGroup(points, zoom, maxZoom) {
    return points[0]?.type === 'bus' && points.length > 8 && zoom < maxZoom;
}

// Os alvos são quadrados. Até uma sobreposição só nos cantos impede o toque.
function overlaps(a, b, spacing) {
    return Math.abs(a.x - b.x) < spacing && Math.abs(a.y - b.y) < spacing;
}

// Uma célula do tamanho do alvo comporta no máximo uma âncora. Só ela e
// suas oito vizinhas podem cobrir o ponto, mesmo em um terminal lotado.
function nearestGroup(columns, site, spacing) {
    let nearest;
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
        const column = columns.get(site.col + dx);
        if (!column) continue;
        for (let dy = -1; dy <= 1; dy++) {
            const group = column.get(site.row + dy);
            if (!group || !overlaps(site, group.anchor, spacing)) continue;
            const { x, y } = group.anchor;
            const distance = (site.x - x) ** 2 + (site.y - y) ** 2;
            // Em empate, mantenha a ordem geográfica, independente da grade.
            if (!nearest || distance < best || (distance === best && group.order < nearest.order)) {
                nearest = group;
                best = distance;
            }
        }
    }
    return nearest;
}

// Apoio e paradas usam pixels de mundo no zoom atual. O centro de cada
// marcador permanece no endereço da âncora ao receber outros locais.
export function groupSupportPoints(points, project, spacing = 46) {
    if (!Number.isFinite(spacing) || spacing <= 0) throw new RangeError('Espaçamento inválido.');
    const sites = points.map(point => {
        const { x, y } = project(point);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Projeção inválida.');
        return { point, x, y, col: Math.floor(x / spacing), row: Math.floor(y / spacing),
            key: String(point.id ?? point.name ?? '') };
    });
    sites.sort((a, b) => a.x - b.x || a.y - b.y || a.key.localeCompare(b.key, 'pt-BR'));

    const groups = [];
    const columns = new Map();
    const pending = [];
    for (const site of sites) {
        if (nearestGroup(columns, site, spacing)) {
            pending.push(site);
            continue;
        }
        const group = { anchor: site, order: groups.length, points: [site.point] };
        groups.push(group);
        if (!columns.has(site.col)) columns.set(site.col, new Map());
        columns.get(site.col).set(site.row, group);
    }

    // Um serviço pode ficar entre dois marcadores. Escolha o mais próximo
    // entre os que o cobririam, sem juntar uma cadeia inteira de endereços.
    for (const site of pending) {
        nearestGroup(columns, site, spacing).points.push(site.point);
    }
    return groups.map(({ anchor: { point }, points }) => ({
        center: { lat: point.lat, lng: point.lng },
        points,
    }));
}
