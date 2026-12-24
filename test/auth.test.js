// Run with: node --test test/auth.test.js
const test = require("node:test");
const assert = require("node:assert");
const { createAuth } = require("../auth.js");

const KEY = "ab".repeat(32);
const req = (headers = {}) => ({ headers });
const cookieOf = (header) => header.split(";")[0];

test("a login is a cookie that only counts with the right signature", () => {
    let time = 1e12;
    const auth = createAuth({ password: "secret", key: KEY, now: () => time });
    const cookie = cookieOf(auth.loginCookie(req()));
    assert.ok(auth.isAdmin(req({ cookie })));
    assert.ok(auth.isAdmin(req({ cookie: `other=1; ${cookie}; more=2` })));
    assert.strictEqual(auth.check(req({ cookie }), undefined), null);
    assert.ok(!auth.isAdmin(req()));
    assert.ok(!auth.isAdmin(req({ cookie: cookie.replace(/=\d+/, "=9999999999999") })));
    assert.ok(!auth.isAdmin(req({ cookie, "sec-fetch-site": "cross-site" })));
    assert.ok(!auth.isAdmin(req({ cookie, "sec-fetch-site": "same-site" })));
    assert.ok(!createAuth({ password: "new", key: KEY, now: () => time }).isAdmin(req({ cookie })));
    assert.ok(!createAuth({ password: "", key: KEY, now: () => time }).isAdmin(req({ cookie })));
    time += 31 * 86400000;
    assert.ok(!auth.isAdmin(req({ cookie })));
});

test("the cookie is hidden from scripts, and secure on https", () => {
    const auth = createAuth({ password: "secret", key: KEY });
    assert.match(auth.loginCookie(req({ origin: "https://mcat.example" })), /HttpOnly; SameSite=Strict; Secure$/);
    assert.doesNotMatch(auth.loginCookie(req({ origin: "http://localhost:8080" })), /Secure/);
});

test("wrong passwords are limited per visitor and in total", () => {
    let time = 1e12;
    const auth = createAuth({ password: "secret", key: KEY, now: () => time });
    const from = (ip) => req({ "x-forwarded-for": `${ip}, 10.0.0.1` });
    for (let i = 0; i < 5; i++) assert.strictEqual(auth.checkPassword(from("1.1.1.1"), "x").status, 401);
    assert.strictEqual(auth.checkPassword(from("1.1.1.1"), "secret").status, 429);
    assert.strictEqual(auth.checkPassword(from("2.2.2.2"), "secret"), null);
    const cookie = cookieOf(auth.loginCookie(req()));
    assert.strictEqual(auth.check(req({ cookie, "x-forwarded-for": "1.1.1.1" })), null); // still logged in
    for (let i = 0; i < 45; i++) auth.checkPassword(from(`3.3.3.${i}`), "x");
    assert.strictEqual(auth.checkPassword(from("2.2.2.2"), "secret").status, 429);
    time += 15 * 60 * 1000 + 1;
    assert.strictEqual(auth.checkPassword(from("1.1.1.1"), "secret"), null);
});

test("an empty password is refused without counting", () => {
    const auth = createAuth({ password: "secret", key: KEY });
    for (let i = 0; i < 9; i++) assert.strictEqual(auth.check(req(), "").status, 401);
    assert.strictEqual(auth.check(req(), "secret"), null);
});
