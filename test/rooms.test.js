// Run with: node --test test/rooms.test.js
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const { createRooms } = require("../rooms.js");

function setup(wait = 40) {
    let time = 1e6;
    const rooms = createRooms({ now: () => time + performance.now(), wait });
    const ask = (body, visitor = "1.1.1.1", req = new EventEmitter()) => rooms.handle(body, visitor, req);
    return { ask, pass: (ms) => { time += ms; } };
}

test("a phone controls the TV, and hears what it plays", async () => {
    const { ask } = setup(2000);
    const tv = await ask({ action: "open" });
    assert.match(tv.code, /^[A-HJ-NP-Z]{5}$/);
    const phone = { code: tv.code.toLowerCase(), id: "p1" };
    const waiting = ask({ action: "wait", ...tv, after: 0, phones: 0 });
    assert.deepStrictEqual(await ask({ action: "send", ...phone, command: { type: "next" } }), { online: true });
    const got = await waiting;
    assert.deepStrictEqual(got.commands, [{ id: 1, type: "next", value: undefined }]);
    const watching = ask({ action: "watch", ...phone, after: 0, online: true });
    await ask({ action: "state", ...tv, state: { playing: true } });
    assert.deepStrictEqual(await watching, { state: { playing: true }, version: 1, online: true });
});

test("the TV hears it when a phone connects", async () => {
    const { ask } = setup(2000);
    const tv = await ask({ action: "open" });
    const waiting = ask({ action: "wait", ...tv, after: 0, phones: 0 });
    ask({ action: "watch", code: tv.code, id: "p1", after: 0, online: true });
    assert.strictEqual((await waiting).phones, 1);
});

test("commands wait for a short break, and sliders keep only the last position", async () => {
    const { ask } = setup();
    const tv = await ask({ action: "open" });
    for (const value of [0.1, 0.2, 0.3]) await ask({ action: "send", code: tv.code, id: "p", command: { type: "volume", value } });
    await ask({ action: "send", code: tv.code, id: "p", command: { type: "toggle" } });
    const { commands } = await ask({ action: "wait", ...tv, after: 0, phones: 0 });
    assert.deepStrictEqual(commands.map((item) => [item.type, item.value]), [["volume", 0.3], ["toggle", undefined]]);
    assert.strictEqual((await ask({ action: "wait", ...tv, after: commands[1].id, phones: 1 })).commands.length, 0);
});

test("only the TV itself can act as the TV", async () => {
    const { ask } = setup();
    const tv = await ask({ action: "open" });
    await assert.rejects(ask({ action: "state", code: tv.code, key: "x", state: {} }), { status: 404 });
    await assert.rejects(ask({ action: "wait", code: tv.code }), { status: 404 });
    assert.notStrictEqual((await ask({ action: "open", code: tv.code, key: "0".repeat(32) })).code, tv.code);
    await assert.rejects(ask({ action: "constructor" }), { status: 400 });
    await assert.rejects(ask({ action: "send", code: tv.code, command: { type: "format" } }), { status: 400 });
});

test("a TV gets its code back, also after a restart of the server", async () => {
    const first = setup();
    const tv = await first.ask({ action: "open" });
    assert.strictEqual((await first.ask({ action: "open", ...tv })).code, tv.code);
    const again = await setup().ask({ action: "open", ...tv });
    assert.deepStrictEqual([again.code, again.key], [tv.code, tv.key]);
});

test("a TV that is off is reported, and forgotten later", async () => {
    const { ask, pass } = setup();
    const tv = await ask({ action: "open" });
    pass(60000);
    assert.strictEqual((await ask({ action: "watch", code: tv.code, id: "p", after: 0, online: true })).online, false);
    pass(20 * 60000);
    await ask({ action: "open" }, "2.2.2.2");
    await assert.rejects(ask({ action: "watch", code: tv.code, id: "p" }), { status: 404 });
});

test("guessing codes is limited", async () => {
    const { ask } = setup();
    const tv = await ask({ action: "open" });
    for (let i = 0; i < 20; i++) await assert.rejects(ask({ action: "watch", code: "ZZZZ", id: "x" }, "9.9.9.9"), { status: 404 });
    await assert.rejects(ask({ action: "watch", code: tv.code, id: "x" }, "9.9.9.9"), { status: 429 });
    assert.ok(await ask({ action: "send", code: tv.code, id: "p", command: { type: "next" } }));
});

test("a phone that leaves does not keep waiting", async () => {
    const { ask } = setup(5000);
    const tv = await ask({ action: "open" });
    const req = new EventEmitter();
    const watching = ask({ action: "watch", code: tv.code, id: "p", after: 0, online: true }, "1.1.1.1", req);
    setTimeout(() => { req.destroyed = true; req.emit("close"); }, 20);
    const start = performance.now();
    await watching;
    assert.ok(performance.now() - start < 1000);
});
