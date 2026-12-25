// Run with: node --test test/song-names.test.js
const test = require("node:test");
const assert = require("node:assert");
const { tidySong, titleLines } = require("../song-names.js");

const check = (song, artist, title, additional = "", genre = "") => {
    const { others, ...found } = tidySong(song);
    assert.deepStrictEqual(found, { artist, title, additional, genre });
};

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

test("the uploader shows which part is the artist", () => {
    for (const site of ["soundcloud.com", "www.youtube.com", "music-assistant"]) {
        const flip = ["Charli xcx", "Club Classics", "Slippy Flip"];
        check({ site, artist: "Slippy", title: "Charli xcx - Club Classics (Slippy Flip)" }, ...flip);
        check({ site, artist: "SLIPPY", title: "Club Classics (Slippy Flip) - Charli xcx" }, ...flip);
        check({ site, artist: "Slippy", title: "Charli xcx - Club Classics [Slippy Flip] (Free DL)" }, ...flip);
        check({ site, artist: "Slippy", title: "Charli xcx - Club Classics - Slippy Flip" }, ...flip);
        check({ site, artist: "Slippy", title: "Club Classics (Slippy Flip)" }, "Slippy", "Club Classics", "Slippy Flip");
        check({ site, artist: "Rogue", title: "Rogue - Rattlesnake" }, "Rogue", "Rattlesnake");
        check({ site, artist: "Rogue Official", title: "Rattlesnake - Rogue" }, "Rogue", "Rattlesnake");
        check({ site, artist: "Rogue", title: "Rattlesnake - Laszlo & Rogue" }, "Laszlo & Rogue", "Rattlesnake");
        check({ site, artist: "Tiësto", title: "Adagio - Tiesto (VIP Mix)" }, "Tiesto (VIP Mix)", "Adagio");
        check({ site, artist: "Slippy", title: "Brand New Song" }, "Slippy", "Brand New Song");
        assert.equal(tidySong({ site, artist: "Slippy", title: "Charli xcx - Club Classics (Slippy Flip)" }).others, undefined);
    }
    check({ site: "soundcloud.com", artist: "Someone", title: "Adele - Live and Let Die" }, "Adele", "Live and Let Die");
    check({ site: "soundcloud.com", artist: "Someone", title: "Someone - Cover Me" }, "Someone", "Cover Me");
    // Part of a name is not the name
    check({ site: "soundcloud.com", artist: "Ed", title: "Red - Blue" }, "Red", "Blue");
});

test("says so when the order can be different", () => {
    const names = (song) => tidySong(song).others.map((item) => `${item.artist} | ${item.title}`);
    assert.deepStrictEqual(names({ site: "soundcloud.com", artist: "Some Channel", title: "Rattlesnake - Rogue" }), ["Rogue | Rattlesnake"]);
    assert.deepStrictEqual(names({ site: "music-assistant", artist: "A", title: "One - Two" }), ["A | One - Two", "Two | One"]);
});

test("titles of streaming services in Music Assistant stay whole", () => {
    const site = "music-assistant";
    check({ site, artist: "Queen", title: "Bohemian Rhapsody - Remastered 2011" }, "Queen", "Bohemian Rhapsody", "Remastered 2011");
    check({ site, artist: "Queen", title: "Love of My Life - Live at Wembley" }, "Queen", "Love of My Life", "Live at Wembley");
    check({ site, artist: "Celine Dion", title: 'My Heart Will Go On - From "Titanic"' }, "Celine Dion", 'My Heart Will Go On - From "Titanic"');
    check({ site, artist: "Stonebank", title: "Stronger (feat. EMEL)" }, "Stonebank", "Stronger (feat. EMEL)");
});

test("puts a short remix behind the title", () => {
    const song = { Title: "Club Classics", Additional: "Slippy Flip" };
    assert.deepStrictEqual(titleLines({ ...song, Joined: true }), { title: "Club Classics (Slippy Flip)", additional: "" });
    assert.deepStrictEqual(titleLines(song), { title: "Club Classics", additional: "Slippy Flip" });
    assert.deepStrictEqual(titleLines({ Title: "Club Classics", Additional: false, Joined: true }), { title: "Club Classics", additional: "" });
    const long = { Title: "Welcome To The Darkness And The Light", Additional: "Jalmaan Flip", Joined: true };
    assert.deepStrictEqual(titleLines(long), { title: long.Title, additional: long.Additional });
});
