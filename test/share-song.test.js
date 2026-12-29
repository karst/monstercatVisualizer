// Run with: node --test test/share-song.test.js
const test = require("node:test");
const assert = require("node:assert");
const { shareHash, readHash } = require("../share-song.js");

const DRIVE = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing&resourcekey=0-x";
const linked = {
    Artist: "Rogue & Laszlo", Title: "Moving On #2 (50%)", Additional: "VIP", Audio: `./api/stream?src=${encodeURIComponent(DRIVE)}`,
    Cover: "https://example.com/a.jpg?x=1&y=2", Genre: "Trap", Color: "#FF8800", CoverLink: undefined
};

test("a song from a link arrives with everything", () => {
    assert.deepStrictEqual(readHash(shareHash(linked)), { ...linked, coverInFile: false });
});

test("a direct link stays a direct link", () => {
    const song = { ...linked, Audio: "https://example.com/my song's (1).mp3" };
    assert.strictEqual(readHash(shareHash(song)).Audio, "https://example.com/my%20song's%20(1).mp3");
});

test("an uploaded song is shared by its place in the list", () => {
    const hash = shareHash({ Artist: "A", Title: "B", Additional: false, Audio: "./audio/a-b.mp3", Cover: "./cover/a-b.jpg", Genre: "House" });
    const song = readHash(hash);
    assert.strictEqual(song.Audio, "./audio/a-b.mp3");
    assert.strictEqual(song.Cover, "./cover/mcat.png");
    assert.strictEqual(song.Additional, false);
});

test("a cover from inside the file is left out, but noted", () => {
    const hash = shareHash({ ...linked, Cover: `data:image/jpeg;base64,${"A".repeat(50000)}` });
    assert.ok(hash.length < 1000);
    assert.strictEqual(readHash(hash).coverInFile, true);
    assert.strictEqual(readHash(hash).Cover, "./cover/mcat.png");
});

test("the store link of Apple comes along, other links do not", () => {
    const CoverLink = "https://music.apple.com/nl/album/x/1";
    assert.strictEqual(readHash(shareHash({ ...linked, CoverLink })).CoverLink, CoverLink);
    assert.strictEqual(readHash(shareHash({ ...linked, CoverLink: "https://evil.example/" })).CoverLink, undefined);
});

test("live sound has no link", () => {
    for (const Audio of ["tab:1", "music:3", "", undefined]) assert.strictEqual(shareHash({ ...linked, Audio }), "");
    assert.strictEqual(shareHash(false), "");
});

test("a link that is not a shared song is ignored", () => {
    for (const hash of ["", "#", "#ABCDE", "#title=x", "#song="]) assert.strictEqual(readHash(hash), null);
});

test("a link cannot bring in anything else than a song", () => {
    const read = (fields) => readHash(`#${new URLSearchParams({ song: "https://example.com/a.mp3", ...fields })}`);
    for (const song of ["javascript:alert(1)", "data:audio/mp3;base64,AA", "http://example.com/a.mp3", "blob:x", "//example.com/a.mp3", "./api/admin", "/api/admin"]) {
        assert.strictEqual(read({ song }), null, song);
    }
    assert.strictEqual(read({ cover: "javascript:alert(1)" }).Cover, "./cover/mcat.png");
    assert.strictEqual(read({ credit: "javascript:alert(1)" }).CoverLink, undefined);
    assert.strictEqual(read({ colour: "red;x" }).Color, undefined);
    assert.strictEqual(read({ title: "x".repeat(5000) }).Title.length, 200);
    assert.strictEqual(read({}).Title, "Unknown title");
    assert.strictEqual(read({}).Genre, "Default");
});
