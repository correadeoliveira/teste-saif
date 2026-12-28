module.exports = ({ config }) => {
    if (process.env.SAIFEN_LOCAL_DEV === "1") {
        return {
            ...config,
            name: "SAIFEN Dev",
            slug: "saifen-dev",
            extra: { localDevelopment: true },
        };
    }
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
