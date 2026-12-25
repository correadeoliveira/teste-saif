import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Accelerometer, Gyroscope } from "expo-sensors";
import { createMotionMonitor } from "./motionMonitor";
import { startSensorStream } from "./sensors";
import { simulateWalking } from "./syntheticImu";
import { STANDARD_GRAVITY, type ImuSample } from "./types";

function harness(t: TestContext) {
    t.mock.timers.enable({ apis: ["setInterval"] });
    let now = 0;
    let receive: (s: ImuSample) => void;
    const stop = t.mock.fn();
    const start = t.mock.fn((fn: (s: ImuSample) => void) => {
        receive = fn;
        return stop;
    });
    const monitor = createMotionMonitor({
        available: async () => ({ accel: true, gyro: false }), start,
    }, () => now);
    const walking = simulateWalking();
    function tick(seconds: number, mode = "walking") {
        for (let i = 0; i < seconds; i++) {
            for (let j = 0; j < 50; j++) {
                const seq = now / 20;
                const s = walking[seq % walking.length];
                if (mode !== "silent") receive({
                    ...s, seq, t: now, delivery_ms: now, clock: "sensor",
                    az: mode === "stationary" ? STANDARD_GRAVITY : s.az,
                });
                now += 20;
            }
            t.mock.timers.tick(1000);
        }
    }
    t.after(() => { void monitor.setForeground(false); });
    return { monitor, start, stop, tick };
}

test("analisa sem abrir uma tela, atualiza uma vez por segundo e reage à mudança de movimento", async (t) => {
    const { monitor, tick, start } = harness(t);
    await monitor.setForeground(true);
    await monitor.setForeground(true);
    const listener = t.mock.fn();
    const off = monitor.subscribe(listener);
    tick(2);
    assert.equal(monitor.getSnapshot().result?.status, "insufficient_signal");
    tick(1);
    assert.equal(monitor.getSnapshot().result?.status, "calibrating");
    assert.equal(monitor.getSnapshot().result?.activity, "moving");
    assert.deepEqual(monitor.getSnapshot().decisions, { expected: 0, atypical: 0 });
    assert.equal(monitor.getSnapshot().quality?.observed_hz, 50);
    assert.equal(monitor.getSnapshot().quality?.gyro_magnitude_rms_rad_s, null);
    off();
    assert.equal(listener.mock.callCount(), 3);
    tick(5, "stationary");
    assert.equal(monitor.getSnapshot().result?.activity, "still");
    assert.equal(monitor.getSnapshot().count, 400);
    assert.equal(start.mock.callCount(), 1);
});

test("limita o sinal em memória e exporta apenas uma cópia relativa dos últimos 10 segundos", async (t) => {
    const { monitor, tick } = harness(t);
    await monitor.setForeground(true);
    tick(9);
    assert.equal(monitor.capture(), null);
    tick(52);
    const saved = monitor.capture()!;
    assert.equal(saved.length, 500);
    assert.equal(saved[0].seq, 0);
    assert.equal(saved[0].delivery_ms, 0);
    assert.equal(saved[0].t, 0);
    assert.equal(saved.at(-1)?.t, 9980);
    assert.equal(monitor.getSnapshot().count, 3050);
    assert.equal(monitor.getSnapshot().quality?.sequence_gaps, 0);
    saved[0].az = 99;
    assert.notEqual(monitor.capture()![0].az, 99);
    await monitor.setForeground(false);
    assert.equal(monitor.capture(), null);
    assert.deepEqual(monitor.getSnapshot(), { state: "inactive", count: 0 });
});

test("perda do sinal, bloqueio e pausa descartam a análise anterior sem religar a pausa manual", async (t) => {
    const { monitor, tick, start, stop } = harness(t);
    await monitor.setForeground(true);
    tick(10);
    tick(2, "silent");
    assert.deepEqual(monitor.getSnapshot(), { state: "silent", count: 500 });
    assert.equal(monitor.capture(), null);
    tick(1);
    assert.equal(monitor.getSnapshot().result?.status, "insufficient_signal");
    await monitor.setForeground(false);
    await monitor.setForeground(true);
    tick(1);
    assert.equal(monitor.getSnapshot().count, 50);
    assert.deepEqual(monitor.getSnapshot().decisions, { expected: 0, atypical: 0 });
    await monitor.setEnabled(false);
    await monitor.setForeground(false);
    await monitor.setForeground(true);
    assert.equal(monitor.getSnapshot().state, "paused");
    assert.equal(start.mock.callCount(), 2);
    assert.equal(stop.mock.callCount(), 2);
    await monitor.setEnabled(true);
    tick(4);
    assert.equal(monitor.getSnapshot().result?.status, "calibrating");
    tick(30);
    assert.equal(monitor.getSnapshot().result?.status, "expected");
});

test("não abre uma inscrição após suspensão durante a consulta dos sensores", async () => {
    const pending = Promise.withResolvers<{ accel: boolean; gyro: boolean }>();
    const start = () => assert.fail("inscrição tardia");
    const monitor = createMotionMonitor({ available: () => pending.promise, start });
    const started = monitor.setForeground(true);
    await monitor.setForeground(false);
    pending.resolve({ accel: true, gyro: true });
    await started;
    assert.equal(monitor.getSnapshot().state, "inactive");
});

test("sensor ausente e falha de registro ficam visíveis", async () => {
    for (const accel of [false, true]) {
        const monitor = createMotionMonitor({
            available: async () => ({ accel, gyro: false }),
            start: () => { throw Error("sensor failed"); },
        });
        await monitor.setForeground(true);
        assert.equal(monitor.getSnapshot().state, "unavailable");
        assert.equal(monitor.capture(), null);
    }
});

test("captura manual compartilha a inscrição nativa e mantém relógio, gyro e sequência próprios", () => {
    const a: ImuSample[] = [];
    const b: ImuSample[] = [];
    const release = startSensorStream((s) => a.push(s));
    const reading = { x: 0, y: 0, z: 1, timestamp: 1 };
    Gyroscope.emit(reading);
    Accelerometer.emit(reading);
    const other = startSensorStream((s) => b.push(s));
    assert.equal(Accelerometer.listeners.size, 1);
    assert.equal(Gyroscope.listeners.size, 1);
    Accelerometer.emit({ ...reading, timestamp: 1.02 });
    assert.equal(a[1].seq, 1);
    assert.equal(a[1].gz, 1);
    assert.equal(b[0].seq, 0);
    assert.equal(b[0].t, 0);
    assert.equal(b[0].gyro_age_ms, null);
    other();
    other();
    Accelerometer.emit({ ...reading, timestamp: 1.04 });
    assert.equal(a.length, 3);
    assert.equal(b.length, 1);
    release();
    assert.equal(Accelerometer.listeners.size, 0);
    assert.equal(Gyroscope.listeners.size, 0);
});

test("conta apenas janelas distintas e permite zerar a referência sem reaproveitar a captura", async (t) => {
    const { monitor, tick } = harness(t);
    await monitor.setForeground(true);
    tick(30);
    assert.equal(monitor.calibration.getSnapshot().moving, 15);
    assert.equal(monitor.getSnapshot().result?.status, "calibrating");
    tick(1);
    assert.equal(monitor.getSnapshot().result?.status, "expected");
    await monitor.setForeground(false);
    await monitor.setForeground(true);
    tick(3);
    assert.equal(monitor.getSnapshot().result?.status, "expected");
    await monitor.resetReference();
    assert.equal(monitor.capture(), null);
    assert.equal(monitor.calibration.getSnapshot().moving, 0);
    tick(3);
    assert.equal(monitor.calibration.getSnapshot().moving, 1);
    assert.equal(monitor.getSnapshot().result?.status, "calibrating");
});
