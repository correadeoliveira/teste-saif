import assert from "node:assert/strict";
import test from "node:test";
import * as FileSystem from "expo-file-system/legacy";
const Sharing = require("expo-sharing");
import { localMapUrl, MAP_ORIGIN, mapRequest, shareAnswers } from "./mapBridge";

test("aceita apenas o documento local e mensagens previstas do mapa", () => {
    assert.ok(localMapUrl(MAP_ORIGIN) && localMapUrl("about:blank"));
    assert.ok(!localMapUrl("https://saifen.invalid/outro"));
    assert.ok(!localMapUrl("https://example.com/"));
    assert.deepEqual(mapRequest('{"type":"locate"}'), { type: "locate" });
    assert.deepEqual(mapRequest('{"type":"mapPosition"}'), { type: "mapPosition" });
    assert.deepEqual(mapRequest('{"type":"ready"}'), { type: "ready" });
    for (const raw of ["?", "null", '{"type":"save"}', '{"type":"share","result":{}}', " ".repeat(33_000)]) {
        assert.equal(mapRequest(raw), null);
    }
});

test("compartilha apenas respostas válidas e apaga o temporário inclusive se o envio falhar", async (t) => {
    const result = { version: 1, completed_at: new Date().toISOString(), answers: { a: ["Sim"] } };
    const request = mapRequest(JSON.stringify({ type: "share", result: { ...result, extra: "discard" } }));
    assert.equal(request?.type, "share");
    assert.deepEqual(JSON.parse(request.json), result);
    let path = "";
    t.mock.method(Sharing, "isAvailableAsync", async () => true);
    t.mock.method(Sharing, "shareAsync", async (file: string) => {
        path = file;
        assert.equal(await FileSystem.readAsStringAsync(file), request.json);
        throw new Error("cancelled");
    });
    await assert.rejects(shareAnswers(request.json), /cancelled/);
    assert.ok(path.startsWith(FileSystem.cacheDirectory!));
    assert.equal((await FileSystem.getInfoAsync(path)).exists, false);
});

test("fontes do mapa só abrem endereços públicos conhecidos e sem parâmetros", () => {
    const url = "https://www.openstreetmap.org/copyright";
    const source = { type: "mapSource", url };
    assert.deepEqual(mapRequest(JSON.stringify(source)), source);
    for (const other of [url + "?gps=1", "javascript:alert(1)", "https://example.org", null]) {
        assert.equal(mapRequest(JSON.stringify({ ...source, url: other })), null);
    }
});
