import assert from "node:assert/strict";
import test from "node:test";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

import configure from "../../app.config.js";

test("o Expo local não herda backend, fila de relatos ou perfil do app normal", async (t) => {
    const config = { name: "Saifen", slug: "saifen", extra: { eas: { projectId: "fixture" } } };
    const previous = { ...process.env };
    const extra = Constants.expoConfig!.extra!;
    t.after(() => {
        process.env = previous;
        Constants.expoConfig!.extra = extra;
    });
    delete process.env.SAIFEN_LOCAL_DEV;
    delete process.env.SAIFEN_ANDROID_MAPS_API_KEY;
    assert.deepEqual(configure({ config }), config);
    process.env.SAIFEN_LOCAL_DEV = "1";
    const local = configure({ config });
    assert.equal(local.slug, "saifen-dev");
    assert.deepEqual(local.extra, { localDevelopment: true });

    // Exercise both Expo sources, even if a caller forgot to strip inherited settings.
    process.env.EXPO_PUBLIC_SUPABASE_URL = "https://example.invalid";
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "fixture";
    Constants.expoConfig!.extra = { ...local.extra, sharedBase: "https://example.invalid/shared" };
    const { env, getSupabaseClient } = await import("./supabase");
    const { reportPanic } = await import("./crimes");
    const { calibrationStorage } = await import("./calibrationStorage");
    assert.equal(getSupabaseClient(), null);
    assert.equal(env.SHARED_BASE, undefined);

    await AsyncStorage.setItem("saifen.panic.queue", "previous");
    await SecureStore.setItemAsync("saifen.motion.summary.v1", "previous");
    const result = await reportPanic({ lat: -23.55, lng: -46.63 });
    assert.ok(result.ok && result.queued);
    assert.equal(JSON.parse((await AsyncStorage.getItem("dev.saifen.panic.queue"))!).length, 1);
    assert.equal(await AsyncStorage.getItem("saifen.panic.queue"), "previous");
    assert.equal(await calibrationStorage.read(), null);
    await calibrationStorage.put("test");
    assert.equal(await calibrationStorage.read(), "test");
    assert.equal(await SecureStore.getItemAsync("saifen.motion.summary.v1"), "previous");
});
