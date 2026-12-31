// Run with: node --test test/genre-picker.test.js
const test = require("node:test");
const assert = require("node:assert");
const { parseHex, trackLabel, withNewGenres } = require("../genre-picker.js");

test("colour codes are accepted in the usual ways", () => {
    for (const ok of ["#ff8800", "FF8800", " #F80 ", "f80"]) assert.strictEqual(parseHex(ok), "#FF8800");
    for (const bad of ["", "#ff88", "red", "#gg0000", "#FF8800; x", null, undefined]) assert.strictEqual(parseHex(bad), "");
});

test("the additional text is part of the name in the list", () => {
    const song = { Artist: "Matduke", Title: "Welcome To The Darkness" };
    assert.strictEqual(trackLabel(song), "Matduke - Welcome To The Darkness");
    assert.strictEqual(trackLabel({ ...song, Additional: false }), "Matduke - Welcome To The Darkness");
    assert.strictEqual(trackLabel({ ...song, Additional: "Jalmaan FLIP" }), "Matduke - Welcome To The Darkness (Jalmaan FLIP)");
    assert.strictEqual(trackLabel({ ...song, Additional: "(RIOT Remix)" }), "Matduke - Welcome To The Darkness (RIOT Remix)");
});

test("new genres are added, and a colour in settings.js wins", () => {
    assert.deepStrictEqual(withNewGenres({ Default: "#FFFFFF" }), { Default: "#FFFFFF", Garage: "#DD51DD", RGB: "#FF00C8", "RGB Pastel": "#FFA8E4" });
    assert.strictEqual(withNewGenres({ Garage: "#123456" }).Garage, "#123456");
});

test("the logo stands in for a missing cover, and stays visible on light colours", () => {
    const { coverSource, logoColor } = require("../genre-picker.js");
    for (const none of ["", undefined, "./cover/mcat.png"]) assert.strictEqual(coverSource(none), "./logo.png");
    assert.strictEqual(coverSource("https://x.com/a.jpg"), "https://x.com/a.jpg");
    assert.strictEqual(logoColor([242, 25, 4]), "rgb(242,25,4)");
    assert.strictEqual(logoColor([255, 255, 255]), "rgb(193,193,193)"); // the gray it always had
    assert.strictEqual(logoColor([0, 0, 0]), "rgb(0,0,0)");
});
