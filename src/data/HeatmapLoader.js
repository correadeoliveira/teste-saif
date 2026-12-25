import { HeatmapLoader, heatmapLoader as remote } from '../../shared/web/heatmap-loader.js';

// Vite injects only public map artifacts in the Expo build. Keep the same
// validation, cache and slice selection logic as the browser client.
export { HeatmapLoader };
export const heatmapLoader = typeof __SAIFEN_ARTIFACTS__ === 'undefined' ? remote : new HeatmapLoader({
    fetcher: async (url) => {
        const data = __SAIFEN_ARTIFACTS__[url];
        return { ok: !!data, json: async () => data };
    },
});
