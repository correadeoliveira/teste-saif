import districts from '../../shared/mobility/districts.json';
import { insideRing } from './points.js';
import support from '../../shared/mobility/support.json';

export const SP_CENTER = [-23.5505, -46.6333];
export const CITY_BOUNDS = [[-24.0084, -46.8262], [-23.3564, -46.3651]];
export const supportPoints = support.points;
export const supportDate = support.meta.accessed;

const accents = new Map([
    'ÁGUA', 'BELÉM', 'BRÁS', 'BRASILÂNDIA', 'BUTANTÃ', 'CANGAÍBA', 'CAPÃO', 'CARRÃO', 'LÍDER',
    'CONSOLAÇÃO', 'GRAJAÚ', 'JAÇANÃ', 'JAGUARÉ', 'JARAGUÁ', 'ÂNGELA', 'SÃO', 'LUÍS', 'JOSÉ',
    'BONIFÁCIO', 'LIMÃO', 'REPÚBLICA', 'SACOMÃ', 'CECÍLIA', 'SAÚDE', 'SÉ', 'TATUAPÉ', 'TREMEMBÉ',
    'CURUÇÁ', 'JACUÍ', 'SÔNIA',
].map(word => [word.normalize('NFD').replace(/\p{M}/gu, ''), word]));

export const neighborhoods = districts.points.map(({ name, center, ring }) => ({
    name: name === 'FREGUESIA DO O' ? 'FREGUESIA DO Ó' :
        name.split(' ').map(word => accents.get(word) || word).join(' '),
    center, ring,
}));

export function districtAt(lat, lng) {
    return neighborhoods.find(d => insideRing(lat, lng, d.ring))?.name;
}
