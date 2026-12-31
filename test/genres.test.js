// Run with: node --test test/genres.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createGenreIndex, songKey } = require("../genres.js");
const { visitorOf } = require("../auth.js");

const newFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "genres-")), "genre-votes.json");
const song = { Artist: "Matduke", Title: "Welcome To The Darkness", Additional: "Jalmaan FLIP" };

test("different spellings are the same song, another version is not", () => {
    assert.strictEqual(songKey(song), songKey({ Artist: "MATDUKE", Title: "Welcome to the Darkness (Jalmaan Flip)" }));
    assert.notStrictEqual(songKey(song), songKey({ ...song, Additional: "" }));
});

test("three different visitors change a genre, one visitor cannot", () => {
    const index = createGenreIndex({ file: newFile(), key: "k" });
    for (let i = 0; i < 5; i++) assert.strictEqual(index.vote(song, "Trance", "HardDance", "a"), "");
    assert.deepStrictEqual(index.state(song, "HardDance", "a").leading, { genre: "Trance", votes: 1 });
    assert.strictEqual(index.vote(song, "Trap", "HardDance", "b"), "");
    assert.strictEqual(index.vote(song, "Trance", "HardDance", "b"), ""); // moves the vote
    assert.strictEqual(index.vote(song, "Trance", "HardDance", "c"), "Trance");
    // changing it back takes more votes than it has now
    for (const visitor of ["d", "e", "f"]) assert.strictEqual(index.vote(song, "House", "Trance", visitor), "");
    assert.strictEqual(index.state(song, "Trance", "x").needed, 4);
    assert.strictEqual(index.vote(song, "House", "Trance", "g"), "House");
});

test("the admin decides until voting is allowed again", () => {
    const index = createGenreIndex({ file: newFile(), key: "k" });
    index.decide(song, "HardDance");
    for (const visitor of ["a", "b", "c", "d"]) assert.strictEqual(index.vote(song, "Trap", "HardDance", visitor), "");
    assert.ok(index.state(song, "HardDance", "a").locked);
    index.unlock(song);
    assert.strictEqual(index.vote(song, "Trap", "HardDance", "a"), "Trap");
});

test("guesses come from the song first, then from the artist", () => {
    const index = createGenreIndex({ file: newFile(), key: "k" });
    const list = [{ Artist: "Stonebank", Title: "The Government", Genre: "HardDance" }, { Artist: "Other", Title: "X", Genre: "Default" }];
    assert.deepStrictEqual(index.guess({ Artist: "stonebank", Title: "The Government" }, list), { genre: "HardDance", from: "song" });
    assert.deepStrictEqual(index.guess({ Artist: "Stonebank feat. EMEL", Title: "Stronger" }, list), { genre: "HardDance", from: "artist" });
    index.vote({ Artist: "Stonebank", Title: "Stronger" }, "Trance", "Default", "a");
    assert.deepStrictEqual(index.guess({ Artist: "Stonebank", Title: "Stronger" }, list), { genre: "Trance", from: "song" });
    assert.deepStrictEqual(index.guess({ Artist: "Stonebank", Title: "New" }, list), { genre: "", from: "" }); // a draw
    assert.deepStrictEqual(index.guess({ Artist: "Nobody", Title: "Y" }, list), { genre: "", from: "" });
});

test("votes survive a restart and a new title, and hold no addresses", () => {
    const file = newFile();
    createGenreIndex({ file, key: "k" }).vote(song, "Trap", "Default", "203.0.113.9");
    assert.ok(!fs.readFileSync(file, "utf8").includes("203.0.113.9"));
    const index = createGenreIndex({ file, key: "k" });
    const better = { ...song, Title: "Welcome" };
    index.rename(song, better);
    assert.strictEqual(index.state(better, "Default", "203.0.113.9").mine, "Trap");
});

test("a damaged file is kept aside", () => {
    const file = newFile();
    fs.writeFileSync(file, "{oops");
    createGenreIndex({ file, key: "k" }).vote(song, "Trap", "Default", "a");
    assert.strictEqual(fs.readFileSync(`${file}.broken`, "utf8"), "{oops");
});

test("too many votes are refused", () => {
    const index = createGenreIndex({ file: newFile(), key: "k" });
    for (let i = 0; i < 60; i++) index.vote({ Artist: "A", Title: `T${i}` }, "Trap", "Default", "a");
    assert.throws(() => index.vote(song, "Trap", "Default", "a"), { status: 429 });
});

test("a visitor cannot make up an address", () => {
    const from = (text) => visitorOf({ headers: { "x-forwarded-for": text } });
    assert.strictEqual(from("9.9.9.9, 203.0.113.9, 172.18.0.1"), "203.0.113.9");
    assert.strictEqual(from("192.168.1.5, 172.18.0.1"), "192.168.1.5");
    assert.strictEqual(from("2001:db8:1:2:aaaa::1"), from("2001:db8:1:2:bbbb::9"));
});

test("a remix is compared with other work of the remixer", () => {
    const index = createGenreIndex({ file: newFile(), key: "k" });
    const list = [{ Artist: "Matduke", Title: "Other", Genre: "Dubstep" }, { Artist: "Someone", Title: "Thing", Additional: "Jalmaan Remix", Genre: "HardDance" }];
    assert.strictEqual(index.guess(song, list).genre, "HardDance");
    assert.strictEqual(index.guess({ ...song, Additional: "" }, list).genre, "Dubstep");
});

test("RGB is a look for one song, so other songs of the artist do not get it", () => {
    const index = createGenreIndex({ file: path.join(os.tmpdir(), `genres-rgb-${process.pid}.json`), key: "k" });
    const list = [{ Artist: "Aero Chord", Title: "Surface", Genre: "RGB" }, { Artist: "Aero Chord", Title: "Break Them", Genre: "RGB Pastel" }, { Artist: "Aero Chord", Title: "Live Mix", Genre: "Trap", Mix: true }];
    assert.deepStrictEqual(index.guess({ Artist: "Aero Chord", Title: "Surface" }, list), { genre: "RGB", from: "song" });
    assert.deepStrictEqual(index.guess({ Artist: "Aero Chord", Title: "Shadows" }, list), { genre: "", from: "" });
});

test("a mix that was removed from the list still says nothing about the artist", () => {
    const index = createGenreIndex({ file: path.join(os.tmpdir(), `genres-mix-${process.pid}.json`), key: "k" });
    index.decide({ Artist: "Teminite", Title: "Live Mix", Mix: true }, "Trance");
    assert.deepStrictEqual(index.guess({ Artist: "Teminite", Title: "Plunder" }, []), { genre: "", from: "" });
});
