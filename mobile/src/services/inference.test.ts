import assert from "node:assert/strict";
import test from "node:test";
import { validateModel, verifySession } from "./inference";
import { loadBundledModel } from "./modelLoader";

test("modelo inválido e janela insuficiente não viram decisões", () => {
    const model = loadBundledModel();
    assert.ok(model && validateModel(model));
    const invalid = { ...model, coef: [] };
    assert.equal(validateModel(invalid), false);
    assert.equal(verifySession([], invalid).status, "unavailable");
    const empty = verifySession([], { ...model, threshold: 0 });
    assert.equal(empty.status, "unavailable");
    if (empty.status === "unavailable") assert.equal(empty.reason, "insufficient_samples");
});

test("modelo demonstrativo dá o mesmo score sem giroscópio", () => {
    const model = loadBundledModel();
    assert.ok(model);
    const samples = Array.from({ length: 501 }, (_, i) => ({
        t: i * 20,
        ax: Math.sin(i / 8),
        ay: Math.cos(i / 8),
        az: 1,
        gx: i / 100,
        gy: i / 200,
        gz: i / 300,
    }));
    const withGyro = verifySession(samples, model);
    const withoutGyro = verifySession(samples.map((sample) => ({ ...sample, gx: 0, gy: 0, gz: 0 })), model);
    assert.equal(withGyro.status, "ok");
    assert.equal(withoutGyro.status, "ok");
    assert.equal(withoutGyro.score, withGyro.score);
});
