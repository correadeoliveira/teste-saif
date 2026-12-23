module.exports = ({ config }) => {
    const androidGoogleMapsApiKey = process.env.SAIFEN_ANDROID_MAPS_API_KEY?.trim();
    if (!androidGoogleMapsApiKey) return config;

    return {
        ...config,
        plugins: [
            ...(config.plugins ?? []),
            ["react-native-maps", { androidGoogleMapsApiKey }],
        ],
    };
};
