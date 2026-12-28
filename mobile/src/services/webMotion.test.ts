import assert from "node:assert/strict";
import test from "node:test";

import { createMotionReader } from "../../../src/pilot/motion.ts";
import { emptyProfile, MIN_OBSERVATIONS, progress, readProfile, type MotionProfile } from "./motionReference";

const reading = (timeStamp: number, x = 0) => ({
    timeStamp, accelerationIncludingGravity: { x, y: 0, z: 9.81 },
});

test("cada janela válida conta uma vez e só emite os histogramas da conta", () => {
    const reader = createMotionReader();
    const original = { ...emptyProfile(), recording: { cursor: 1, until: 2 } };
    let profile: MotionProfile = original;
    for (let i = 0; i < 215; i++) {
        const result = reader.push(reading(i * 20), profile);
        if (i !== 99 && i !== 199) {
            assert.equal(result, null);
            continue;
        }
        assert.deepEqual(result?.signal, { count: 100, hz: 50, activity: "still", accepted: true });
        assert.ok(result.profile);
        assert.deepEqual(Object.keys(result.profile).sort(), ["moving", "still", "version"]);
        assert.deepEqual(readProfile(JSON.stringify(result.profile)), result.profile);
        assert.notEqual(result.profile.moving[0], profile.moving[0]);
        profile = result.profile;
    }
    assert.deepEqual(progress(profile), { still: 2, moving: 0 });
    assert.deepEqual(profile.still[4], Array(20).fill(0));
    assert.deepEqual(progress(original), { still: 0, moving: 0 });
});

test("o giroscópio usa graus por segundo e exige os três eixos", () => {
    for (const [beta, activity, hasGyro] of [[6, "still", true], [8, "moving", true], [null, "still", false]] as const) {
        const reader = createMotionReader();
        const profile = emptyProfile();
        let result;
        for (let i = 0; i < 100; i++) {
            result = reader.push({ ...reading(i * 20), rotationRate: { alpha: 0, beta, gamma: 0 } }, profile);
        }
        assert.equal(result?.signal.activity, activity);
        assert.equal(result.profile?.[activity][4].includes(1), hasGyro);
    }
});

test("descarta sinal incompleto, zerado, esparso, interrompido e fora de ordem", () => {
    const reader = createMotionReader();
    const profile = emptyProfile();
    for (let i = 0; i <= 100; i++) {
        assert.equal(reader.push({ timeStamp: i * 20, accelerationIncludingGravity: null }, profile), null);
        assert.equal(reader.push({ timeStamp: i * 20, accelerationIncludingGravity: { x: 0, y: 0, z: 0 } }, profile), null);
        assert.equal(reader.push(reading(i * 20, NaN), profile), null);
        assert.equal(reader.push(reading(NaN), profile), null);
        assert.equal(reader.push(reading(1e30), profile), null);
        assert.equal(reader.push(reading(i * 40), profile), null);
        assert.equal(reader.push(reading(i * 40 - 20), profile), null);
    }
    reader.clear();
    for (let i = 0; i < 100; i++) {
        if (i < 30 || i >= 40) assert.equal(reader.push(reading(i * 20), profile), null);
    }
    reader.clear();
    for (let i = 0; i < 100; i++) {
        if (i === 75) reader.clear();
        assert.equal(reader.push(reading(i * 20), profile), null);
    }
});

test("limita a leitura a 100 Hz e mede movimento mesmo sem giroscópio", () => {
    const reader = createMotionReader();
    const profile = emptyProfile();
    let count = 0;
    for (let t = 0; t < 2000; t++) {
        const result = reader.push(reading(t, Math.sin(t / 100)), profile);
        if (!result) continue;
        assert.equal(result.signal.hz, 100);
        assert.ok(result.signal.count <= 200);
        assert.equal(result.signal.activity, "moving");
        count++;
    }
    assert.equal(count, 1);
});

test("um trecho a 60 Hz fora do padrão da conta não gera atualização", () => {
    const reader = createMotionReader();
    const profile = emptyProfile();
    for (const histogram of profile.still) histogram[0] = MIN_OBSERVATIONS;
    let result;
    for (let i = 0; i < 120; i++) {
        result = reader.push(reading(i * 1000 / 60, 0.2 * Math.sin(i / 3)), profile);
    }
    assert.deepEqual(result?.signal, { count: 120, hz: 60, activity: "still", accepted: false });
    assert.equal(result?.profile, undefined);
    assert.equal(progress(profile).still, MIN_OBSERVATIONS);
});
