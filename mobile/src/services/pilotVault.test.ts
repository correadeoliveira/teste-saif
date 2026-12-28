import test from "node:test";
import assert from "node:assert/strict";
import { initial, newKey, openKey, seal, unseal } from "../../../src/pilot/vault";

test("pilot sync • authenticates account, key and revision without exporting recording times", async () => {
    const code = newKey();
    const first = await openKey(code);
    const next = await openKey(code);
    const expected = initial();
    expected.profile.moving[0][3] = 1;
    for (const row of expected.profile.moving.slice(1, 4)) row[0]++;
    expected.category = "urgencia";
    expected.largeText = true;
    const source = { ...expected, profile: { ...expected.profile, recording: { cursor: 10, until: 20 } } };
    const cipher = await seal(first, "alice", 1, source);
    assert.equal(cipher.length, 308);
    assert.notEqual(cipher, await seal(first, "alice", 1, source));
    assert.deepEqual(await unseal(next, "alice", 1, cipher), expected);
    await assert.rejects(unseal(next, "bob", 1, cipher));
    await assert.rejects(unseal(next, "alice", 2, cipher));
    await assert.rejects(unseal(await openKey(newKey()), "alice", 1, cipher));
    await assert.rejects(unseal(next, "alice", 1, cipher.slice(1)));
});

test("pilot sync • invalid summary and key are rejected before saving", async () => {
    const settings = initial();
    settings.profile.still[0][0] = 241;
    await assert.rejects(seal(await openKey(newKey()), "alice", 1, settings));
    assert.throws(() => openKey("1234"));
});
