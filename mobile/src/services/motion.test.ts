import assert from "node:assert/strict";
import test from "node:test";

import { analyzeMotion, motionFeatures, validateMotionModel } from "./motion";
import { sensorIntervalMs } from "./imuMerge";
import { loadMotionModel } from "./modelLoader";
import { simulateWalking } from "./syntheticImu";
import { STANDARD_GRAVITY } from "./types";

test("compara o uso esperado e o desvio com a referência mais próxima", () => {
    const samples = simulateWalking();
    const model = loadMotionModel();
    assert.ok(model && validateMotionModel(model));
    const walking = analyzeMotion(samples, model);
    assert.equal(walking.status, "expected");
    assert.equal(walking.context, "walking");
    assert.deepEqual(analyzeMotion(samples, model), walking);

    const stationary = analyzeMotion(samples.map((s) => ({ ...s, az: STANDARD_GRAVITY })), model);
    assert.equal(stationary.status, "expected");
    assert.equal(stationary.context, "stationary");

    const heavy = samples.map((s) => ({ ...s, az: STANDARD_GRAVITY + 6 * (s.az - STANDARD_GRAVITY) }));
    assert.equal(analyzeMotion(heavy, model).status, "atypical");
});

test("captura curta ou interrompida fica sem decisão", () => {
    const samples = simulateWalking();
    const model = loadMotionModel();
    const oneWindow = analyzeMotion(samples.slice(0, 100), model);
    assert.deepEqual(oneWindow, { status: "insufficient_signal", n_windows: 1 });
    const gapped = samples.filter((s) => s.t < 1950 || s.t > 8000);
    assert.equal(analyzeMotion(gapped, model).status, "insufficient_signal");
    assert.equal(analyzeMotion(samples, null).status, "model_unavailable");
});

test("rejeita leitura zerada e detecta rotação com magnitude constante", () => {
    const model = loadMotionModel();
    const zero = simulateWalking().map((point) => ({ ...point, az: 0 }));
    assert.deepEqual(analyzeMotion(zero, model), { status: "insufficient_signal", n_windows: 0 });
    const rotating = zero.map((point) => {
        const phase = 2 * Math.PI * 1.8 * point.t / 1000;
        return { ...point, ax: STANDARD_GRAVITY * Math.cos(phase), ay: STANDARD_GRAVITY * Math.sin(phase) };
    });
    const [, deviation, , energy, jerk, periodicity] = motionFeatures(rotating.slice(0, 100));
    assert.ok(deviation < 1e-12);
    assert.ok(energy > 90 && jerk > 100 && periodicity > 0.6);
    assert.equal(analyzeMotion(rotating, model).status, "atypical");
});

test("gyro só muda o resultado com cobertura suficiente", () => {
    const model = loadMotionModel();
    const walking = simulateWalking();
    const missing = walking.map((point) => ({ ...point, gx: 10 }));
    const sparse = missing.map((point, i) => ({ ...point, gyro_age_ms: i % 2 ? 0 : null }));
    const present = missing.map((point) => ({ ...point, gyro_age_ms: 0 }));
    assert.deepEqual(analyzeMotion(sparse, model), analyzeMotion(walking, model));
    assert.equal(analyzeMotion(present, model).status, "atypical");
});

test("cadência Android tolera o filtro estrito do expo-sensors para 50, 60 e 100 Hz", () => {
    const model = loadMotionModel();
    for (const hz of [50, 60, 100]) {
        let last = -Infinity;
        const samples = Array.from({ length: hz * 10 }, (_, i) => ({
            t: Math.round(i * 1000 / hz), ax: 0, ay: 0, az: STANDARD_GRAVITY, gx: 0, gy: 0, gz: 0,
        })).filter(({ t }) => {
            if (t - last <= sensorIntervalMs("android")) return false;
            last = t;
            return true;
        });
        assert.equal(analyzeMotion(samples, model).status, "expected");
    }
    assert.equal(sensorIntervalMs("ios"), 20);
});
