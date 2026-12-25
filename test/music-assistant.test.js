const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { readAddress, labelOf, socketOf, isHome } = require("../music-address");
const { createAuth } = require("../auth");

test("reads addresses the way people type them", () => {
    assert.deepEqual(readAddress(" 192.168.1.20 "), { host: "192.168.1.20", port: 8927 });
    assert.deepEqual(readAddress("192.168.1.20:8929"), { host: "192.168.1.20", port: 8929 });
    assert.deepEqual(readAddress("http://192.168.1.20:8095/#/home"), { host: "192.168.1.20", port: 8927 });
    assert.deepEqual(readAddress("http://homeassistant:8123"), { host: "homeassistant", port: 8927 });
    assert.deepEqual(readAddress("ws://ma.lan:8927/sendspin"), { host: "ma.lan", port: 8927 });
    assert.deepEqual(readAddress("[fd00::5]"), { host: "fd00::5", port: 8927 });
    for (const wrong of ["", "   ", "a b", "http://", "http://me:secret@host"]) assert.throws(() => readAddress(wrong), { status: 400 });
});

test("knows which addresses are inside a home", () => {
    const home = (text) => isHome(readAddress(text));
    for (const yes of ["192.168.1.20", "10.0.0.4:8929", "172.16.0.1", "172.31.9.9", "127.0.0.1", "localhost", "[fd00::5]", "[fe80::1]", "ma.local"]) assert.ok(home(yes), yes);
    for (const no of ["8.8.8.8", "172.32.0.1", "192.169.1.1", "homeassistant", "example.com", "192.168.1.20.example.com", "[2001:db8::1]"]) assert.ok(!home(no), no);
    assert.equal(socketOf(readAddress("192.168.1.20")), "ws://192.168.1.20:8927/sendspin");
    assert.equal(socketOf(readAddress("[fd00::5]:9000")), "ws://[fd00::5]:9000/sendspin");
    assert.equal(labelOf(readAddress("192.168.1.20:8927")), "192.168.1.20");
});

test("a TV pass is short, and is not a login", () => {
    let time = 1e12;
    const auth = createAuth({ password: "secret", key: "k", now: () => time });
    const pass = auth.musicPass();
    const cookie = auth.musicCookie({ headers: {} }).split(";")[0];
    const value = cookie.split("=")[1];
    assert.ok(auth.isMusicPass(pass));
    assert.ok(auth.mayPlayMusic({ headers: { cookie } }));
    assert.ok(!auth.isAdmin({ headers: { cookie } }));
    assert.ok(!auth.isAdmin({ headers: { cookie: `mcat_admin=${value}` } }));
    assert.ok(!auth.isAdmin({ headers: { cookie: `mcat_admin=${pass}` } }));
    assert.ok(!auth.mayPlayMusic({ headers: { cookie: `mcat_music=${pass}` } }));
    assert.ok(!auth.mayPlayMusic({ headers: { cookie, "sec-fetch-site": "cross-site" } }));
    assert.ok(auth.mayPlayMusic({ headers: { cookie: auth.loginCookie({ headers: {} }).split(";")[0] } }));
    time += 11 * 60000;
    assert.ok(!auth.isMusicPass(pass));
    const other = createAuth({ password: "new password", key: "k", now: () => time });
    assert.ok(!other.mayPlayMusic({ headers: { cookie } }));
});

test("the whole way through the server", async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcat-"));
    fs.writeFileSync(path.join(dir, "settings.js"), "let settings = {};\nlet songList = [{ Info: 1 }];\n");
    // A pretend Music Assistant: remembers what it was asked, and echoes
    const seen = [];
    const pretend = http.createServer((req, res) => {
        seen.push(req.url);
        const image = req.url.startsWith("/imageproxy");
        res.writeHead(200, { "Content-Type": image ? "image/png" : "text/html" });
        res.end(image ? "PNG" : "private page");
    });
    pretend.on("upgrade", (req, socket) => {
        seen.push(req.headers);
        socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
        socket.pipe(socket);
    });
    await new Promise((done) => pretend.listen(0, "127.0.0.1", done));
    const there = pretend.address().port;
    const port = 20000 + Math.floor(Math.random() * 20000);
    const server = spawn(process.execPath, [path.join(__dirname, "../upload-server.js")], { env: { ...process.env, PORT: port, VISUALIZER_DIR: dir, UPLOAD_PASSWORD: "pw" } });
    t.after(() => { server.kill(); pretend.closeAllConnections(); pretend.close(); fs.rmSync(dir, { recursive: true }); });
    await new Promise((done) => server.stdout.once("data", done));

    const base = `http://127.0.0.1:${port}`;
    const post = (url, body, cookie = "") => fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
    const get = (url, cookie = "") => fetch(base + url, { headers: { cookie } });
    const cookieOf = (response) => response.headers.get("set-cookie").split(";")[0];
    const upgrade = (cookie, origin = "http://127.0.0.1") => new Promise((done) => {
        const socket = net.connect(port, "127.0.0.1", () => socket.write(`GET /api/music/stream HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: abc\r\nCookie: ${cookie}\r\n${origin ? `Origin: ${origin}\r\n` : ""}\r\n`));
        let text = "";
        socket.on("data", (part) => {
            text += part;
            if (text.includes(" 101 ") && !text.includes("hello")) socket.write("hello");
            else { socket.destroy(); done(text); }
        });
        socket.on("error", () => done(text));
    });

    // Visitors learn nothing and get nowhere
    assert.deepEqual(await (await get("/api/music")).json(), { allowed: false, address: "" });
    assert.deepEqual(await (await get("/api/music?check")).json(), { allowed: false, address: "" });
    assert.equal((await post("/api/music", { address: "127.0.0.1" })).status, 401);
    assert.equal((await post("/api/music", { pass: "123.abc" })).status, 401);
    assert.equal((await get("/api/music/cover?src=http://x/imageproxy")).status, 401);
    assert.match(await upgrade(""), /403/);

    const admin = cookieOf(await post("/api/admin", { password: "pw" }));
    assert.match(await upgrade(admin), /409/); // no address yet
    const wrong = await post("/api/music", { address: "127.0.0.1:1" }, admin);
    assert.equal(wrong.status, 502);
    assert.match((await wrong.json()).error, /cannot reach Music Assistant/);
    assert.deepEqual(await (await get("/api/music", admin)).json(), { allowed: true, address: "" });
    assert.equal((await post("/api/music", { address: `127.0.0.1:${there}` }, admin)).status, 200);

    assert.match(await upgrade(admin), /101[^]*hello/);
    const headers = seen.find((item) => typeof item === "object");
    assert.equal(headers.cookie, undefined);
    assert.equal(headers["sec-websocket-key"], "abc");
    assert.match(await upgrade(admin, "https://evil.example"), /403/);
    assert.match(await upgrade(admin, ""), /403/);

    // Covers: only pictures, and only from that computer, whatever name is in the link
    const cover = (src) => get(`/api/music/cover?src=${encodeURIComponent(src)}`, admin);
    assert.equal(await (await cover(`http://elsewhere.example:${there}/imageproxy?path=a`)).text(), "PNG");
    assert.ok(seen.includes("/imageproxy?path=a"));
    assert.equal((await cover(`http://127.0.0.1:${there}/config`)).status, 400);
    assert.equal((await cover(`http://127.0.0.1:${there}/x/../config/imageproxy`)).status, 404);
    assert.equal((await cover("file:///etc/passwd")).status, 400);

    // A TV gets its pass from the phone of the admin only
    const tv = await (await post("/api/room", { action: "open" })).json();
    const command = { action: "send", code: tv.code, id: "phone", command: { type: "music", value: { address: "192.168.1.20", pass: "mine" } } };
    assert.equal((await post("/api/room", command)).status, 200); // a guest sends an address only
    assert.equal((await post("/api/room", command, admin)).status, 200);
    const { commands } = await (await post("/api/room", { action: "wait", ...tv, after: 0 })).json();
    assert.deepEqual(commands[0].value, { address: "192.168.1.20", pass: "" });
    const tvCookie = cookieOf(await post("/api/music", { pass: commands[1].value.pass }));
    assert.match(await upgrade(tvCookie), /101[^]*hello/);
    assert.equal((await post("/api/music", { address: "1.2.3.4" }, tvCookie)).status, 401);
    assert.equal((await post("/api/link", {}, tvCookie)).status, 401);
});
