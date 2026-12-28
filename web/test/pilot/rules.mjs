import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

// Deliberately ignore environment configuration. These tests can only target
// the two loopback emulators and never use real credentials or profile data.
const AUTH = "http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/";
const DB = "http://127.0.0.1:18080/v1/";
const ROOT = "projects/demo-saifen/databases/(default)/documents";
const ADMIN = "owner";
const DAY = 86_400_000;
const today = () => Math.floor(Date.now() / DAY);
const timestamp = ms => ({ timestampValue: new Date(ms).toISOString() });
const cipher = "AB+/".repeat(77);
const profile = user => `${ROOT}/profiles/${user.uid}`;
const member = user => `${ROOT}/members/${user.uid}`;

async function request(url, token, body) {
    const headers = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await fetch(url, {
        method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers, body: body ? JSON.stringify(body) : undefined,
    });
    // Never print response bodies. Auth responses include tokens and emails.
    return { status: response.status, data: await response.json() };
}

async function auth(method, body, admin = false) {
    const path = admin ? `projects/demo-saifen/accounts:${method}` : `accounts:${method}?key=demo-saifen`;
    const { status, data } = await request(AUTH + path, admin ? ADMIN : null, body);
    assert.equal(status, 200, `Auth emulator • ${method}`);
    return data;
}

async function account(t, kind = "verified") {
    const credentials = kind === "anonymous" ? {} : {
        email: `${randomUUID()}@example.invalid`, password: randomUUID(),
    };
    const login = await auth("signUp", { ...credentials, returnSecureToken: true });
    assert.ok(login.localId && login.idToken);
    const user = { uid: login.localId, token: login.idToken };
    t.after(async () => {
        try {
            await commit(ADMIN, erase(user), 200);
        } finally {
            await auth("delete", { idToken: user.token });
        }
    });
    if (kind === "verified") {
        await auth("update", { localId: user.uid, emailVerified: true }, true);
        const session = await auth("signInWithPassword", { ...credentials, returnSecureToken: true });
        assert.ok(session.localId === user.uid && session.idToken);
        user.token = session.idToken;
    }
    return user;
}

async function get(user, path, expected) {
    const { status, data } = await request(DB + path, user.token);
    assert.equal(status, expected, "Firestore • leitura");
    return data;
}

async function commit(token, writes, expected) {
    const { status } = await request(DB + ROOT + ":commit", token, { writes });
    assert.equal(status, expected, "Firestore • gravação");
}

function permission(user, enabled = true, duration = DAY) {
    return { update: { name: member(user), fields: {
        enabled: { booleanValue: enabled }, until: timestamp(Date.now() + duration),
    } } };
}

function update(user, revision = 1, writes = 1, day = today()) {
    return {
        update: { name: profile(user), fields: {
            cipher: { stringValue: cipher }, revision: { integerValue: String(revision) },
            writes: { integerValue: String(writes) }, day: { integerValue: String(day) },
        } },
        updateTransforms: [{ fieldPath: "updated", setToServerValue: "REQUEST_TIME" }],
    };
}

async function seed(user, revision, writes, day = today()) {
    const write = update(user, revision, writes, day);
    delete write.updateTransforms;
    write.update.fields.updated = timestamp(Math.min(Date.now(), (day + 1) * DAY) - 120_000);
    await commit(ADMIN, [write], 200);
}

const erase = user => [{ delete: profile(user) }, { delete: member(user) }];

test("titulares verificados só consultam o próprio perfil e não listam contas", async t => {
    const a = await account(t);
    const b = await account(t);
    await commit(ADMIN, [permission(a), permission(b)], 200);
    await get(a, profile(a), 404);
    await commit(a.token, [update(a)], 200);
    await commit(b.token, [update(b)], 200);
    const { fields } = await get(a, profile(a), 200);
    assert.deepEqual(Object.keys(fields).sort(), ["cipher", "day", "revision", "updated", "writes"]);
    assert.ok(fields.cipher.stringValue === cipher);
    assert.equal(fields.revision.integerValue, "1");
    assert.ok(Number.isFinite(Date.parse(fields.updated.timestampValue)));
    await get(a, ROOT + "/profiles", 403);
    await get(a, ROOT + "/members", 403);
    await get(a, member(a), 403);
    await commit(a.token, [permission(a)], 403);
    await get(b, profile(a), 403);
    await get(a, profile(b), 403);
    await seed(a, 1, 1);
    await commit(b.token, [update(a, 2, 2)], 403);
    await commit(b.token, erase(a), 403);
    await get(a, profile(a), 200);
});

test("sem sessão, anônimo e e-mail não confirmado ficam sem acesso mesmo com convite", async t => {
    for (const kind of ["anonymous", "unverified"]) {
        const user = await account(t, kind);
        await commit(ADMIN, [permission(user)], 200);
        await commit(user.token, [update(user)], 403);
        await commit(null, [update(user)], 403);
        await seed(user, 1, 1);
        await get(user, profile(user), 403);
        await get({ token: null }, profile(user), 403);
        await commit(user.token, erase(user), 403);
    }
});

test("a gravação exige os campos previstos, hora do servidor e contadores iniciais", async t => {
    const user = await account(t);
    await commit(ADMIN, [permission(user)], 200);
    for (const proposal of [update(user, 2), update(user, 1, 2), update(user, 1, 1, today() - 1)]) {
        await commit(user.token, [proposal], 403);
    }
    for (const invalid of [cipher.slice(1), cipher + "A", cipher.slice(1) + "=", "_" + cipher.slice(1)]) {
        const write = update(user);
        write.update.fields.cipher.stringValue = invalid;
        await commit(user.token, [write], 403);
    }
    const extra = update(user);
    extra.update.fields.note = { stringValue: "test" };
    await commit(user.token, [extra], 403);
    const missing = update(user);
    delete missing.update.fields.cipher;
    await commit(user.token, [missing], 403);
    for (const key of ["revision", "day", "writes"]) {
        const wrongType = update(user);
        wrongType.update.fields[key] = { doubleValue: key === "day" ? today() : 1 };
        await commit(user.token, [wrongType], 403);
    }
    const localTime = update(user);
    delete localTime.updateTransforms;
    localTime.update.fields.updated = timestamp(Date.now() - DAY);
    await commit(user.token, [localTime], 403);
    await get(user, profile(user), 404);
});

test("aplica intervalo, revisão, limite diário e virada do dia UTC", async t => {
    const user = await account(t);
    await commit(ADMIN, [permission(user)], 200);
    await commit(user.token, [update(user)], 200);
    await commit(user.token, [update(user, 2, 2)], 403);
    await seed(user, 101, 59);
    await commit(user.token, [update(user, 101, 60)], 403);
    await commit(user.token, [update(user, 103, 60)], 403);
    await commit(user.token, [update(user, 102, 1)], 403);
    await commit(user.token, [update(user, 102, 60)], 200);
    await seed(user, 102, 60);
    await commit(user.token, [update(user, 103, 61)], 403);
    await seed(user, 102, 60, today() - 1);
    await commit(user.token, [update(user, 103, 2)], 403);
    await commit(user.token, [update(user, 103, 1)], 200);
    await seed(user, 1_000_000, 1);
    await commit(user.token, [update(user, 1_000_001, 2)], 403);
});

test("dois aparelhos concorrentes não conseguem confirmar a mesma revisão duas vezes", async t => {
    const user = await account(t);
    await commit(ADMIN, [permission(user)], 200);
    await seed(user, 40, 10);
    const first = update(user, 41, 11);
    const second = update(user, 41, 11);
    second.update.fields.cipher.stringValue = "CD+/".repeat(77);
    const replies = await Promise.all([first, second].map(write =>
        request(DB + ROOT + ":commit", user.token, { writes: [write] })));
    assert.equal(replies.filter(r => r.status === 200).length, 1);
    assert.ok(replies.some(r => r.status === 403 || r.status === 409));
    const { fields } = await get(user, profile(user), 200);
    assert.equal(fields.revision.integerValue, "41");
    assert.equal(fields.writes.integerValue, "11");
    const winner = replies[0].status === 200 ? first : second;
    assert.ok(fields.cipher.stringValue === winner.update.fields.cipher.stringValue);
});

test("exclusão exige remover o convite junto e impede recriação sem autorização", async t => {
    const user = await account(t);
    await commit(ADMIN, [permission(user)], 200);
    await commit(user.token, [update(user)], 200);
    for (const write of erase(user)) await commit(user.token, [write], 403);
    await commit(user.token, erase(user), 200);
    await get(user, profile(user), 403);
    await commit(user.token, [update(user)], 403);
    await commit(user.token, [permission(user), update(user)], 403);
    await commit(ADMIN, [permission(user)], 200);
    await get(user, profile(user), 404);
    await commit(user.token, [{ delete: member(user) }], 200);
    await get(user, profile(user), 403);
});

test("revogar ou expirar o acesso bloqueia leitura e escrita, preservando exclusão", async t => {
    const user = await account(t);
    for (const grant of [permission(user, false), permission(user, true, -DAY), permission(user, true, 31 * DAY), null]) {
        await commit(ADMIN, [permission(user)], 200);
        await seed(user, 10, 5);
        await get(user, profile(user), 200);
        await commit(ADMIN, [grant ?? { delete: member(user) }], 200);
        await get(user, profile(user), 403);
        await commit(user.token, [update(user, 11, 6)], 403);
        await commit(user.token, grant ? erase(user) : [{ delete: profile(user) }], 200);
        await commit(user.token, [update(user)], 403);
    }
});
