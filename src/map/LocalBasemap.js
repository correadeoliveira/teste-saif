export function createLocalBasemap(L) {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        className: 'saifen-basemap',
        attribution: '&copy; OpenStreetMap',
    });
}
