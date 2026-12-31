// Run with: node --test test/markers-server.test.js. Starts the real server on a temporary folder.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const PORT = 39217;
const site = `http://127.0.0.1:${PORT}`;
const audio = "./audio/a-b.mp3";
let dir, server, cookie;

const post = (where, body, headers = {}) => fetch(`${site}${where}`, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body)
});
const songs = () => new Function(`${fs.readFileSync(path.join(dir, "settings.js"), "utf8")}\nreturn songList;`)().slice(1);
const markers = [{ Time: 45, Fade: 1, Genre: "DNB" }, { Time: 90.5, Fade: 0, Genre: "Default", Color: "#FF8800" }];

test.before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "markers-"));
    fs.writeFileSync(path.join(dir, "settings.js"), `let settings = { genreColors: { Default: "#FFFFFF", Trap: "#8C0F27", DNB: "#F21904" } };
let songList = [{ Info: "x" }, { Artist: "A", Title: "B", Additional: false, Audio: "${audio}", Cover: "./cover/mcat.png", Genre: "Trap", CoverLink: "https://music.apple.com/x" },
    { Artist: "C", Title: "D", Additional: false, Audio: "./audio/c-d.mp3", Cover: "./cover/mcat.png", Genre: "Trap" }];`);
    server = spawn(process.execPath, [path.join(__dirname, "..", "upload-server.js")], { env: { ...process.env, PORT, VISUALIZER_DIR: dir, UPLOAD_PASSWORD: "test-only" } });
    await new Promise((resolve, reject) => { server.stdout.once("data", resolve); server.once("exit", reject); });
    const login = await post("/api/admin", { password: "test-only" });
    cookie = login.headers.get("set-cookie").split(";")[0];
});
test.after(() => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test("only the admin can save markers", async () => {
    assert.strictEqual((await post("/api/markers", { audio, genre: "Trap", markers })).status, 401);
    assert.strictEqual(songs()[0].Markers, undefined);
});

test("markers are saved with the song, and other songs stay the same", async () => {
    const response = await post("/api/markers", { audio, genre: "DNB", color: "", markers }, { cookie });
    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(songs()[0].Markers, markers);
    assert.strictEqual(songs()[0].Genre, "DNB");
    assert.strictEqual(songs()[0].CoverLink, "https://music.apple.com/x");
    assert.strictEqual("Markers" in songs()[1], false);
});

test("editing the names or the genre keeps the markers", async () => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ action: "save", trackIndex: "1", artist: "A", title: "New name", genre: "Trap" })) form.set(name, value);
    assert.strictEqual((await fetch(`${site}/api/edit`, { method: "POST", body: form, headers: { cookie } })).status, 200);
    assert.strictEqual(songs()[0].Title, "New name");
    assert.deepStrictEqual(songs()[0].Markers, markers);
    assert.strictEqual((await post("/api/genre", { artist: "A", title: "New name", genre: "DNB" }, { cookie })).status, 200);
    assert.strictEqual(songs()[0].Genre, "DNB");
    assert.deepStrictEqual(songs()[0].Markers, markers);
});

test("a link that is updated without markers keeps them, and an empty list removes them", async () => {
    const src = "https://example.com/a.mp3";
    const send = (extra) => post("/api/link", { src, artist: "E", title: "F", genre: "Trap", ...extra }, { cookie });
    await send({ markers });
    await send({});
    assert.deepStrictEqual(songs()[2].Markers, markers);
    await post("/api/markers", { audio: src, genre: "Trap", markers: [] }, { cookie });
    assert.strictEqual(songs()[2].Markers, undefined);
});

test("unknown songs and genres are refused", async () => {
    assert.strictEqual((await post("/api/markers", { audio: "./audio/no.mp3", genre: "Trap", markers }, { cookie })).status, 404);
    assert.strictEqual((await post("/api/markers", { audio: "", genre: "Trap", markers }, { cookie })).status, 404);
    assert.strictEqual((await post("/api/markers", { audio, genre: "constructor", markers }, { cookie })).status, 400);
});

test("a mix is uploaded in pieces, and keeps its songs when it is edited", async () => {
    const id = "ab".repeat(16);
    const part = (offset, body, headers = { cookie }) => fetch(`${site}/api/upload-part?id=${id}&offset=${offset}`, { method: "POST", headers, body });
    assert.strictEqual((await part(0, "abc", {})).status, 401);
    assert.strictEqual((await part(0, "abc", { "X-Upload-Password": "test-only" })).status, 200);
    const again = await part(0, "abc");
    assert.deepStrictEqual([again.status, (await again.json()).size], [409, 3]);
    assert.strictEqual((await part(3, "def")).status, 200);
    const send = (where, fields) => {
        const form = new FormData();
        for (const [name, value] of Object.entries(fields)) form.set(name, value);
        return fetch(`${site}${where}`, { method: "POST", body: form, headers: { cookie } });
    };
    const upload = { artist: "DJ", title: "Long", genre: "Trap", mix: "yes", uploadId: id, songFileName: "x.mp3" };
    assert.strictEqual((await send("/api/upload", { ...upload, songFileSize: "7" })).status, 400);
    assert.strictEqual((await send("/api/upload", { ...upload, songFileSize: "6" })).status, 200);
    assert.strictEqual(fs.readFileSync(path.join(dir, "audio", "dj-long.mp3"), "utf8"), "abcdef");
    const mix = () => songs().find((item) => item.Artist === "DJ");
    assert.strictEqual(mix().Mix, true);

    const list = [{ Time: 0, Artist: "A", Title: "B" }, { Time: 252, Artist: "C", Title: "D", Genre: "DNB", Cover: "https://x.com/a.jpg" }];
    assert.strictEqual((await post("/api/markers", { audio: mix().Audio, genre: "Trap", markers, songs: list }, { cookie })).status, 200);
    assert.deepStrictEqual(mix().Songs, list);
    await post("/api/markers", { audio: mix().Audio, genre: "DNB", markers: [] }, { cookie });
    assert.deepStrictEqual(mix().Songs, list);
    const edit = { action: "save", trackIndex: String(songs().findIndex((item) => item.Artist === "DJ") + 1), artist: "DJ", title: "Longer", genre: "Trap" };
    assert.strictEqual((await send("/api/edit", edit)).status, 200);
    assert.deepStrictEqual([mix().Title, mix().Mix, mix().Songs.length], ["Longer", true, 2]);
    await send("/api/edit", { ...edit, mix: "no" });
    assert.deepStrictEqual([mix().Mix, mix().Songs.length], [false, 2]);
});
