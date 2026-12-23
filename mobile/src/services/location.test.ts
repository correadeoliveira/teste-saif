import assert from "node:assert/strict";
import test from "node:test";

import { resetMock, setMock } from "../../test/shims/expo-location.cjs";
import { getCurrent, requestPermission, watch } from "./location";

test("denied GPS returns no coordinates for map, alert or reports", async (t) => {
    t.after(resetMock);
    assert.equal(await getCurrent(), null);
});

test("GPS descarta posição antiga e rejeita a atual se for imprecisa", async (t) => {
    t.after(resetMock);
    setMock("permission", () => ({ status: "granted" }));
    const coords = { latitude: -23.5, longitude: -46.6, accuracy: 12 };
    setMock("cached", () => ({ coords, timestamp: Date.now() - 120_000 }));
    setMock("current", () => ({ coords: { ...coords, accuracy: 800 }, timestamp: Date.now() }));
    assert.equal(await getCurrent(), null);
    setMock("current", () => ({ coords: { ...coords, latitude: -23.6 }, timestamp: Date.now() }));
    assert.equal((await getCurrent())?.lat, -23.6);
});

test("permission is requested once for simultaneous GPS consumers", async (t) => {
    t.after(resetMock);
    let prompts = 0;
    setMock("permission", () => {
        prompts++;
        return { status: "granted" };
    });
    const result = await Promise.all([requestPermission(), requestPermission()]);
    assert.deepEqual(result, [true, true]);
    assert.equal(prompts, 1);
});

test("foreground watch removes a subscription acquired after cancellation", async (t) => {
    t.after(resetMock);
    setMock("permission", () => ({ status: "granted" }));
    let cancel: (() => void) | undefined;
    let observed = false;
    const removed = new Promise<void>((resolve) => {
        setMock("watch", () => {
            cancel?.();
            return { remove: resolve };
        });
        cancel = watch(() => { observed = true; });
    });
    await removed;
    assert.equal(observed, false);
});
