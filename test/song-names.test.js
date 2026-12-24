// Run with: node --test test/song-names.test.js
const test = require("node:test");
const assert = require("node:assert");
const { tidySong } = require("../song-names.js");

const check = (song, artist, title, additional = "", genre = "") => assert.deepStrictEqual(tidySong(song), { artist, title, additional, genre });

test("video titles hold the artist, the title and sometimes the genre", () => {
    const site = "www.youtube.com";
    check({ site, artist: "Monstercat Uncaged", title: "Rogue - Moving On [Monstercat Release]" }, "Rogue", "Moving On");
    check({ site, artist: "Monstercat: Uncaged", title: "[Hard Dance] - Stonebank - The Government [Monstercat Release]" }, "Stonebank", "The Government", "", "Hard Dance");
    check({ site, artist: "X", title: "Matduke - Welcome To The Darkness (Jalmaan Flip) (Official Video)" }, "Matduke", "Welcome To The Darkness", "Jalmaan Flip");
    check({ site, artist: "Rogue - Topic", title: "Moving On" }, "Rogue", "Moving On");
    check({ site, artist: "Artist", title: "Song - VIP Mix" }, "Artist", "Song", "VIP Mix");
    check({ site, artist: "Artist", title: "[Untitled]" }, "Artist", "[Untitled]");
});

test("streaming services already have separate fields", () => {
    const site = "open.spotify.com";
    check({ site, artist: "Stonebank, EMEL", title: "Stronger (feat. EMEL)" }, "Stonebank, EMEL", "Stronger (feat. EMEL)");
    check({ site, artist: "Matduke", title: "Welcome - Jalmaan Flip" }, "Matduke", "Welcome", "Jalmaan Flip");
    check({ site, artist: "A", title: "One - Two" }, "A", "One - Two");
    check({ site }, "", "");
});
