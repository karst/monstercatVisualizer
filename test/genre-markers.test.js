// Run with: node --test test/genre-markers.test.js
const test = require("node:test");
const assert = require("node:assert");
const { cleanMarkers, markerAt, mixAt, packMarkers, unpackMarkers } = require("../genre-markers.js");
const { shareHash, readHash } = require("../share-song.js");

const at = (Time, Genre, Fade = 1) => ({ Time, Fade, Genre });

test("the colour is fully switched on the marker, after a fade in front of it", () => {
    const markers = [at(10, "DNB")];
    assert.deepStrictEqual(mixAt(markers, 9), { from: -1, to: -1, mix: 0 });
    assert.deepStrictEqual(mixAt(markers, 9.5), { from: -1, to: 0, mix: 0.5 });
    assert.deepStrictEqual(mixAt(markers, 10), { from: 0, to: 0, mix: 0 });
});

test("without a fade it switches at once", () => {
    assert.strictEqual(mixAt([at(10, "DNB", 0)], 9.99).mix, 0);
    assert.strictEqual(mixAt([at(10, "DNB", 0)], 10).from, 0);
});

test("a fade never starts before the previous marker or the start", () => {
    const markers = [at(2, "DNB", 5), at(3, "Trap", 5)];
    assert.deepStrictEqual(mixAt(markers, 1), { from: -1, to: 0, mix: 0.5 });
    assert.deepStrictEqual(mixAt(markers, 2), { from: 0, to: 0, mix: 0 });
    assert.deepStrictEqual(mixAt(markers, 2.5), { from: 0, to: 1, mix: 0.5 });
});

test("skipping past several markers lands on the last one", () => {
    const markers = [at(1, "A"), at(2, "B"), at(3, "C")];
    assert.strictEqual(markerAt(markers, 100), 2);
    assert.strictEqual(markerAt(markers, 0), -1);
});

test("there is no limit on the number of markers", () => {
    const many = Array.from({ length: 500 }, (_, i) => at(i + 1, "DNB"));
    assert.strictEqual(cleanMarkers(many).length, 500);
});

test("markers are put in order, one per moment, and nonsense is left out", () => {
    const cleaned = cleanMarkers([at(9, "B"), at(3, "A", 99), at(9, "C", -4), at(0, "X"), at(-1, "X"), at("x", "X"), null, 5,
        { Time: 4, Fade: "", Genre: { a: 1 }, Color: "red;x", extra: 1 }, { Time: 5, Genre: "House", Color: "#ff8800" }]);
    assert.deepStrictEqual(cleaned, [at(3, "A", 10), at(4, "Default"), { ...at(5, "House"), Color: "#FF8800" }, at(9, "C", 0)]);
    for (const wrong of [null, undefined, "x", {}]) assert.deepStrictEqual(cleanMarkers(wrong), []);
});

test("markers survive a link", () => {
    const markers = [at(45, "DNB"), at(60.25, "A_b*c & 100%", 0.5), { ...at(118.5, "Default", 0), Color: "#FF8800" }];
    assert.deepStrictEqual(unpackMarkers(packMarkers(markers)), markers);
    assert.deepStrictEqual(unpackMarkers("x*1_2*5_1_%E0*7_1_DNB"), [at(7, "DNB")]);
    const song = { Artist: "A", Title: "B", Audio: "https://example.com/a.mp3", Genre: "Trap", Markers: markers };
    assert.deepStrictEqual(readHash(shareHash(song)).Markers, markers);
    assert.strictEqual("Markers" in readHash(shareHash({ ...song, Markers: undefined })), false);
});
