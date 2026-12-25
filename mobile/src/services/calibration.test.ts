import assert from "node:assert/strict";
import test from "node:test";
import { createCalibration, type CalibrationStorage } from "./calibration";
import { calibrationStorage } from "./calibrationStorage";
import { emptyProfile, readProfile, MIN_OBSERVATIONS } from "./motionReference";
import { simulateWalking } from "./syntheticImu";
import { STANDARD_GRAVITY } from "./types";

function signal(offset = 0, scale = 1) {
    return simulateWalking().slice(0, 200).map((s) => ({
        ...s, clock: "sensor" as const, t: s.t + offset, az: STANDARD_GRAVITY + (s.az - STANDARD_GRAVITY) * scale,
    }));
}

function storage() {
    let saved: string | null = null;
    const disk: CalibrationStorage = {
        read: async () => saved,
        put: async (data) => { saved = data; },
        disable: async () => { saved = "off"; },
    };
    return disk;
}

test("resume após abrir de novo, sem gravar eixos, horários, GPS ou IDs", async () => {
    const disk = storage();
    const first = createCalibration(disk);
    await first.initialize();
    for (let i = 0; i < 8; i++) first.analyze(signal(i * 4000));
    await first.flush();
    const raw = (await disk.read())!;
    assert.ok(raw.length < 1500);
    const data = JSON.parse(raw);
    assert.deepEqual(Object.keys(data).sort(), ["moving", "still", "version"]);
    for (const key of ["moving", "still"]) assert.ok(data[key].flat().every(Number.isInteger));
    const next = createCalibration(disk);
    await next.initialize();
    assert.equal(next.getSnapshot().moving, 16);
    assert.equal(next.compare(signal()).status, "expected");
    assert.equal(next.compare(signal(0, 0)).status, "calibrating");
    assert.equal(next.getSnapshot().moving, 16);
});

test("o mesmo sinal pode ser habitual para um aparelho e incomum para outro", async () => {
    const gentle = createCalibration();
    const strong = createCalibration();
    for (let i = 0; i < 8; i++) {
        gentle.analyze(signal(i * 4000));
        strong.analyze(signal(i * 4000, 5));
    }
    assert.equal(gentle.compare(signal(0, 5)).status, "atypical");
    assert.equal(strong.compare(signal(0, 5)).status, "expected");
    const before = gentle.getSnapshot().moving;
    for (let i = 8; i < 16; i++) gentle.analyze(signal(i * 4000, 5));
    assert.equal(gentle.getSnapshot().moving, before);
});

test("recusa simulação, sinal esparso, quedas, dados zerados e duplicatas", () => {
    const m = createCalibration();
    m.analyze(simulateWalking());
    m.analyze(signal().filter((_, index) => index % 2 === 0));
    m.analyze(signal().map((s) => ({ ...s, az: 0 })));
    m.analyze(signal().filter((s) => s.t % 1000 < 400));
    assert.equal(m.getSnapshot().moving + m.getSnapshot().still, 0);
    m.analyze(signal());
    m.analyze(signal());
    assert.equal(m.getSnapshot().moving, 2);
});

test("a referência cabe no cofre e mantém a escala após reduzir contagens antigas", async () => {
    const m = createCalibration(calibrationStorage);
    await m.initialize();
    for (let i = 0; i < 260; i++) {
        const batch = signal(i * 4000, i % 2 ? 1 : 0);
        m.analyze(i % 3 === 0 ? batch : batch.map((s) => ({ ...s, gyro_age_ms: 0 })));
    }
    await m.flush();
    const raw = (await calibrationStorage.read())!;
    assert.ok(raw.length < 1500);
    assert.ok(readProfile(raw));
    assert.ok(m.getSnapshot().moving >= MIN_OBSERVATIONS && m.getSnapshot().moving <= 240);
    assert.equal(m.compare(signal()).status, "expected");
    await m.reset();
    assert.equal(await calibrationStorage.read(), "off");
    assert.equal(m.getSnapshot().moving, 0);
    assert.equal(m.getSnapshot().still, 0);
});

test("desligar a memória durante uma escrita impede que o resumo reapareça", async () => {
    const disk = storage();
    const write = disk.put;
    const gate = Promise.withResolvers<void>();
    disk.put = async (data) => { await gate.promise; await write(data); };
    const calib = createCalibration(disk);
    await calib.initialize();
    calib.analyze(signal());
    const writing = calib.flush();
    const removing = calib.setRemember(false);
    gate.resolve();
    await Promise.all([writing, removing]);
    assert.equal(await disk.read(), "off");
    const again = createCalibration(disk);
    await again.initialize();
    assert.equal(again.getSnapshot().remember, false);
    again.analyze(signal());
    await again.flush();
    assert.equal(await disk.read(), "off");
    await again.setRemember(true);
    assert.ok(readProfile((await disk.read())!));
});

test("dados corrompidos e falhas de armazenamento mantêm a análise em memória", async () => {
    const disk = storage();
    const wrong = emptyProfile();
    wrong.moving[0][0] = -1;
    assert.throws(() => readProfile(JSON.stringify(wrong)));
    wrong.moving[0][0] = 4;
    assert.throws(() => readProfile(JSON.stringify(wrong)));
    await disk.put("not-json");
    const calib = createCalibration(disk);
    await calib.initialize();
    assert.ok(calib.getSnapshot().error);
    assert.equal(calib.getSnapshot().remember, false);
    assert.equal(calib.analyze(signal()).status, "calibrating");
    disk.put = async () => { throw Error("locked"); };
    await calib.setRemember(true);
    assert.equal(calib.getSnapshot().remember, false);
    assert.ok(calib.getSnapshot().error);
});
