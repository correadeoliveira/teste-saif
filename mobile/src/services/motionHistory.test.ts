import assert from "node:assert/strict";
import test from "node:test";
import { createCalibration, type CalibrationStorage } from "./calibration";
import { createMotionHistory, type Recorder } from "./motionHistory";
import { emptyProfile, readProfile } from "./motionReference";
import { simulateWalking } from "./syntheticImu";

const HOUR = 3_600_000;
const START = 1_790_000_000_000;
const still = [9.80665, 0.01, 0.001, 0.32, 0.05];
const moving = [9.81, 0.41, 0.25, 6.5, 0.82];
function harness() {
    let value: string | null = null;
    let clock = START;
    const storage: CalibrationStorage = {
        read: async () => value,
        put: async (summary) => { value = summary; },
        disable: async () => { value = "off"; },
    };
    const requests: number[] = [];
    const queries: number[][] = [];
    const jobs: boolean[] = [];
    const recorder: Recorder = {
        status: async () => "authorized",
        record: async () => { requests.push(clock); return true; },
        read: async (from, to) => { queries.push([from, to]); return [still, moving]; },
    };
    const host = {
        recorder,
        requestPermission: async () => {},
        schedule: async (on: boolean) => { jobs.push(on); },
    };
    const open = () => {
        const calibration = createCalibration(storage, () => clock);
        const history = createMotionHistory(calibration, host, () => clock);
        return { calibration, history };
    };
    return { open, storage, host, queries, requests, jobs, tick: (ms: number) => { clock += ms; }, ...open() };
}

test("Expo Go e ausência de consentimento não ativam o gravador", async () => {
    const h = harness();
    const go = createMotionHistory(h.calibration, null);
    await go.setEnabled(true);
    assert.equal(go.getSnapshot().status, "unsupported");
    await h.history.setForeground(true);
    await h.history.setForeground(false);
    await h.history.runWorker();
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.queries, []);
    assert.equal(await h.storage.read(), null);
});

test("permissão é solicitada só ao ativar e revogação interrompe leitura e renovação", async () => {
    const h = harness();
    let prompts = 0;
    h.host.recorder.status = async () => prompts ? "authorized" : "undetermined";
    h.host.requestPermission = async () => { prompts++; };
    await h.history.setForeground(true);
    assert.equal(prompts, 0);
    await h.history.setEnabled(true);
    assert.equal(prompts, 1);
    assert.deepEqual(h.jobs, [true]);
    await h.history.setForeground(false);
    h.tick(9 * HOUR);
    h.host.recorder.status = async () => "denied";
    await h.history.runWorker();
    assert.equal(h.history.getSnapshot().status, "denied");
    assert.equal(h.calibration.getSnapshot().recording, undefined);
    assert.deepEqual(h.requests, [START]);
    assert.deepEqual(h.queries, []);
    assert.deepEqual(h.jobs, [true, false]);
});

test("retorno separa a parte já entregue da cauda atrasada e ignora o uso em primeiro plano", async () => {
    const h = harness();
    await h.history.setForeground(true);
    await h.history.setEnabled(true);
    h.tick(45_000);
    await h.history.setForeground(false);
    h.tick(300_000);
    await h.history.setForeground(true);
    assert.deepEqual(h.queries, [[START + 45_000, START + 165_000]]);
    assert.equal(h.history.getSnapshot().pending, true);
    h.tick(179_999);
    await h.history.refresh();
    assert.equal(h.queries.length, 1);
    h.tick(1);
    await Promise.all([h.history.refresh(), h.history.refresh()]);
    assert.deepEqual(h.queries[1], [START + 165_000, START + 345_000]);
    assert.equal(h.queries.length, 2);
    assert.equal(h.history.getSnapshot().accepted, 4);
    assert.equal(h.history.getSnapshot().pending, false);
    const saved = JSON.parse((await h.storage.read())!);
    assert.deepEqual(Object.keys(saved).sort(), ["moving", "recording", "still", "version"]);
    assert.deepEqual(Object.keys(saved.recording).sort(), ["cursor", "until"]);
    assert.equal(saved.moving[4].reduce((a: number, b: number) => a + b), 0);
    assert.equal(h.calibration.getSnapshot().moving, 2);
    assert.equal(h.calibration.getSnapshot().still, 2);
});

test("tarefas concorrentes paginam a coleta e reabertura não reaproveita intervalos", async () => {
    const h = harness();
    await h.history.setForeground(true);
    await h.history.setEnabled(true);
    await h.history.setForeground(false);
    h.tick(HOUR);
    await Promise.all([h.history.runWorker(), h.history.runWorker()]);
    assert.equal(h.queries.length, 4);
    assert.equal(h.queries[0][0], START);
    for (const [i, [from, to]] of h.queries.entries()) {
        if (i) assert.equal(from, h.queries[i - 1][1]);
        assert.ok(to - from <= 900_000);
    }
    const cold = h.open();
    await cold.history.runWorker();
    assert.equal(h.queries.length, 4);
    h.tick(60_000);
    await cold.history.setForeground(true);
    assert.deepEqual(h.queries[4], [START + HOUR - 180_000, START + HOUR - 120_000]);
    assert.equal(cold.calibration.getSnapshot().moving, 5);
});

test("não repete sinal ao vivo após encerramento inesperado", async () => {
    const h = harness();
    await h.history.setForeground(true);
    await h.history.setEnabled(true);
    h.tick(10_000);
    h.calibration.analyze(simulateWalking().map((s) => ({ ...s, clock: "sensor" })));
    await h.calibration.flush();
    h.tick(300_000);
    await h.open().history.setForeground(true);
    assert.equal(h.queries[0][0], START + 10_000);
});

test("falha do agendador permite recuperar dados ao voltar e renovar sem ler lacunas", async () => {
    const h = harness();
    h.host.schedule = async () => { throw Error("restricted"); };
    await h.history.setForeground(true);
    await h.history.setEnabled(true);
    assert.equal(h.history.getSnapshot().deferred, true);
    await h.history.setForeground(false);
    h.tick(14 * HOUR);
    await h.open().history.setForeground(true);
    assert.equal(h.queries.at(-1)?.[1], START + 12 * HOUR);
    assert.deepEqual(h.requests, [START, START + 14 * HOUR]);
    assert.equal(JSON.parse((await h.storage.read())!).recording.cursor, START + 14 * HOUR);
    h.tick(73 * HOUR);
    await h.open().history.setForeground(true);
    // At age 73 h the first hour has expired, leaving 11 h of the second request.
    assert.equal(h.queries.length, 48 + 44);
    assert.equal(h.queries[48][0], START + 15 * HOUR);
    assert.equal(h.queries.at(-1)?.[1], START + 26 * HOUR);
    h.tick(85 * HOUR);
    await h.open().history.setForeground(true);
    assert.equal(h.queries.length, 48 + 44);
});

test("desativar durante uma consulta descarta o resultado e a preferência persiste", async () => {
    const h = harness();
    await h.history.setEnabled(true);
    h.tick(5 * 60_000);
    const started = Promise.withResolvers<void>();
    const result = Promise.withResolvers<number[][]>();
    h.host.recorder.read = async () => { started.resolve(); return result.promise; };
    const job = h.history.runWorker();
    await started.promise;
    const stop = h.history.setEnabled(false);
    result.resolve([moving]);
    await Promise.all([job, stop]);
    const cold = h.open();
    await cold.history.setForeground(true);
    assert.equal(cold.calibration.getSnapshot().moving, 0);
    assert.equal(cold.calibration.getSnapshot().recording, undefined);
    assert.equal(cold.history.getSnapshot().status, "off");
});

test("expiração, amostras inválidas e falha de leitura não contaminam a referência", async () => {
    const h = harness();
    await h.history.setEnabled(true);
    h.tick(HOUR);
    let expired = false;
    h.host.recorder.read = async () => { expired = true; return [moving]; };
    await h.history.runWorker(() => !expired);
    assert.equal(h.calibration.getSnapshot().recording?.cursor, START);
    h.host.recorder.read = async () => null;
    assert.equal(await h.history.runWorker(), false);
    assert.equal(h.calibration.getSnapshot().recording?.cursor, START);
    h.host.recorder.read = async () => [[0, 0, 0, 0, 0], [NaN], [9, 0, -1, 0, 0], [9, 0, 0, 500, 0], [9, 0, 1, 0, 2]];
    await h.history.runWorker();
    assert.equal(h.calibration.getSnapshot().moving + h.calibration.getSnapshot().still, 0);
});

test("não renova com o cofre bloqueado, memória desligada ou metadados inválidos", async () => {
    const h = harness();
    await h.history.setEnabled(true);
    const read = h.storage.read;
    h.storage.read = async () => { throw Error("locked"); };
    const cold = h.open();
    h.tick(10 * HOUR);
    assert.equal(await cold.history.runWorker(), false);
    assert.equal(h.requests.length, 1);
    h.storage.read = read;
    await cold.history.setForeground(true);
    assert.equal(h.requests.length, 2);
    await cold.calibration.setRemember(false);
    await cold.history.refresh();
    await cold.history.setEnabled(true);
    assert.equal(await read(), "off");
    assert.equal(h.requests.length, 2);
    const invalid = { ...emptyProfile(), recording: { cursor: 100, until: 10 ** 12 } };
    assert.equal(readProfile(JSON.stringify(invalid)).recording, undefined);
});

test("a própria caixa de permissão pode suspender o app antes do início da coleta", async () => {
    const h = harness();
    await h.history.setForeground(true);
    let authorized = false;
    h.host.recorder.status = async () => authorized ? "authorized" : "undetermined";
    h.host.requestPermission = async () => {
        void h.history.setForeground(false);
        h.tick(2_000);
        void h.history.setForeground(true);
        h.tick(200);
        authorized = true;
    };
    await h.history.setEnabled(true);
    await h.history.refresh();
    assert.equal(h.history.getSnapshot().status, "enabled");
    assert.equal(h.queries.length, 0);
    assert.equal(h.requests.length, 1);
});

test("uma consulta temporariamente indisponível é repetida sem incluir o primeiro plano", async () => {
    const h = harness();
    await h.history.setForeground(true);
    await h.history.setEnabled(true);
    await h.history.setForeground(false);
    h.tick(5 * 60_000);
    const read = h.host.recorder.read;
    h.host.recorder.read = async () => null;
    assert.equal(await h.history.setForeground(true), false);
    assert.ok(h.history.getSnapshot().pending);
    h.host.recorder.read = read;
    h.tick(4 * 60_000);
    await h.history.refresh();
    await h.history.refresh();
    assert.deepEqual(h.queries, [[START, START + 5 * 60_000]]);
    assert.equal(h.history.getSnapshot().pending, false);
});

test("não existe coleta ao recusar a permissão ou sem suporte do aparelho", async () => {
    for (const status of ["denied", "unavailable"] as const) {
        const h = harness();
        h.host.recorder.status = async () => status;
        await h.history.setEnabled(true);
        assert.equal(h.history.getSnapshot().status, status);
        assert.equal(h.requests.length, 0);
        assert.equal(h.calibration.getSnapshot().recording, undefined);
    }
});
