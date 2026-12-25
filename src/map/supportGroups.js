// Os alvos são quadrados. Até uma sobreposição só nos cantos impede o toque.
function overlaps(a, b, spacing) {
    return Math.abs(a.x - b.x) < spacing && Math.abs(a.y - b.y) < spacing;
}

// Projete todo o cadastro ativo em pixels de mundo, no zoom atual. Nenhum
// centro depende da borda da tela ou se move ao receber outros serviços.
export function groupSupportPoints(points, project, spacing = 46) {
    if (!Number.isFinite(spacing) || spacing <= 0) throw new RangeError('Espaçamento inválido.');
    const sites = points.map(point => {
        const { x, y } = project(point);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Projeção inválida.');
        return { point, x, y, key: String(point.id ?? point.name ?? '') };
    });
    sites.sort((a, b) => a.x - b.x || a.y - b.y || a.key.localeCompare(b.key, 'pt-BR'));

    const groups = [];
    const pending = [];
    for (const site of sites) {
        if (groups.some(group => overlaps(site, group.anchor, spacing))) pending.push(site);
        else groups.push({ anchor: site, points: [site.point] });
    }

    // Um serviço pode ficar entre dois marcadores. Escolha o mais próximo
    // entre os que o cobririam, sem juntar uma cadeia inteira de endereços.
    for (const site of pending) {
        let nearest;
        let best = Infinity;
        for (const group of groups) {
            const anchor = group.anchor;
            if (!overlaps(site, anchor, spacing)) continue;
            const distance = (site.x - anchor.x) ** 2 + (site.y - anchor.y) ** 2;
            if (distance < best) {
                nearest = group;
                best = distance;
            }
        }
        nearest.points.push(site.point);
    }
    return groups.map(({ anchor: { point }, points }) => ({
        center: { lat: point.lat, lng: point.lng },
        points,
    }));
}
