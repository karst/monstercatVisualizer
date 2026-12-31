// Run with: node --test test/mix-songs.test.js
const test = require("node:test");
const assert = require("node:assert");
const { cleanSongs, isMix, songAt, allMarkers, readName, nameOf, parseTracklist, packSongs, unpackSongs } = require("../mix-songs.js");
const { shareHash, readHash } = require("../share-song.js");

test("a file counts as a mix from 15 minutes, unless you say otherwise", () => {
    assert.strictEqual(isMix({}, 899), false);
    assert.strictEqual(isMix({}, 900), true);
    assert.strictEqual(isMix({}, NaN), false);
    assert.strictEqual(isMix({ Mix: false }, 5000), false);
    assert.strictEqual(isMix({ Mix: true }, 60), true);
});

test("tracklists are read in the ways people write them", () => {
    const read = (line) => parseTracklist(line).songs[0];
    const song = { Time: 252, Artist: "Au5", Title: "Snowblind (feat. Tasha Baxter)" };
    for (const line of ["4:12 Au5 - Snowblind (feat. Tasha Baxter)", "[04:12] Au5 – Snowblind (feat. Tasha Baxter)", "00:04:12 - Au5 - Snowblind (feat. Tasha Baxter)",
        "2. 4:12 Au5 - Snowblind (feat. Tasha Baxter)", "Au5 - Snowblind (feat. Tasha Baxter) 4:12", "Au5 - Snowblind (feat. Tasha Baxter) - (4:12)",
        "4:12 | Au5 - Snowblind (feat. Tasha Baxter)", "4:12 - 8:30 Au5 - Snowblind (feat. Tasha Baxter)", "4:12 2. Au5 - Snowblind (feat. Tasha Baxter)"]) {
        assert.deepStrictEqual(read(line), song, line);
    }
    assert.deepStrictEqual(read("1:02:03 Jay-Z - 99 Problems"), { Time: 3723, Artist: "Jay-Z", Title: "99 Problems" });
    assert.deepStrictEqual(read("62:03 ID"), { Time: 3723, Artist: "", Title: "ID" });
    assert.deepStrictEqual(read("0:00 r-906 - プシ"), { Time: 0, Artist: "r-906", Title: "プシ" });
});

test("lines without a time are counted, and the order does not matter", () => {
    const { songs, skipped } = parseTracklist("Tracklist:\n\n5:00 B - Two\n0:00 A - One\nw/ C - Three\n9:00");
    assert.deepStrictEqual(songs.map((item) => item.Title), ["One", "Two"]);
    assert.strictEqual(skipped, 3);
});

test("nonsense is left out", () => {
    assert.deepStrictEqual(cleanSongs([null, 5, { Time: -1, Title: "x" }, { Time: 3 }, { Time: "x", Title: "x" }, { Title: "x" },
        { Time: 4, Title: " Y ", Artist: {}, Cover: "javascript:alert(1)", Color: "red", extra: 1 }]), [{ Time: 4, Artist: "", Title: "Y" }]);
    assert.deepStrictEqual(cleanSongs("x"), []);
});

test("a genre on a song is a switch, and one made by hand wins at the same moment", () => {
    const songs = [{ Time: 0, Title: "a", Genre: "Trap" }, { Time: 60, Title: "b", Genre: "DNB" }, { Time: 120, Title: "c" }, { Time: 180, Title: "d", Genre: "House" }];
    const markers = [{ Time: 90, Fade: 3, Genre: "Trance" }, { Time: 180, Fade: 0, Genre: "Dubstep" }];
    assert.deepStrictEqual(allMarkers({ Songs: songs, Markers: markers }).map((item) => `${item.Time} ${item.Genre} ${item.Fade}`), ["60 DNB 1", "90 Trance 3", "180 Dubstep 0"]);
    assert.deepStrictEqual(allMarkers({ Songs: songs, Markers: markers, Mix: false }), markers);
    assert.deepStrictEqual(allMarkers({}), []);
    assert.strictEqual(songAt(songs, 119.9), 1);
    assert.strictEqual(songAt([{ Time: 5 }], 1), -1);
});

test("the songs of a mix survive a link", () => {
    const songs = [{ Time: 0, Artist: "A_b*c~d%2A", Title: "x & y", Additional: "VIP" }, { Time: 61.5, Artist: "", Title: "プシ", Genre: "RGB Pastel" }, { Time: 99, Artist: "C", Title: "D", Color: "#FF8800" }];
    assert.deepStrictEqual(unpackSongs(packSongs(songs)), songs);
    const mix = { Artist: "A", Title: "B", Audio: "https://example.com/a.mp3", Genre: "Trap", Mix: true, Songs: songs };
    const read = readHash(shareHash(mix));
    assert.deepStrictEqual(read.Songs, songs);
    assert.strictEqual(read.Mix, true);
    assert.strictEqual(readHash(shareHash({ ...mix, Songs: undefined, Mix: false })).Mix, false);
    assert.strictEqual("Mix" in readHash(shareHash({ ...mix, Songs: undefined, Mix: undefined })), false);
});

test("a list copied from YouTube works: links as times, no line breaks, mashups", () => {
    const list = "[0:00](https://www.youtube.com/watch?v=bJ94QVW76Q0) Teminite - The Kraken [Choir] [0:30](https://www.youtube.com/watch?v=bJ94QVW76Q0&t=30s) Teminite - Thundering Typhoons [1:57](https://www.youtube.com/watch?v=bJ94QVW76Q0&t=117s) Teminite - The Kraken x Teminite - Plunder [Mashup] [3:16](https://www.youtube.com/watch?v=bJ94QVW76Q0&t=196s) Teminite - Electroctopi x Teminite & Jonah Hitchens - Sesh The Seven Seas [Mashup] [12:53](https://www.youtube.com/watch?v=bJ94QVW76Q0&t=773s&pp=0gcJCTIAlc8ueATH) Teminite - Unstoppable x Teminite & Starr Chen - Fireflies [Mashup] [19:02](https://www.youtube.com/watch?v=bJ94QVW76Q0&t=1142s) Teminite (& RIOT?) - ID x Teminite - Sail Away [Mashup] [28:20](https://www.youtube.com/watch?v=bJ94QVW76Q0&t=1700s) Teminite - Thundering Typhoons";
    const want = [[0, "Teminite", "The Kraken", "Choir"], [30, "Teminite", "Thundering Typhoons"], [117, "Teminite", "The Kraken x Plunder", "Mashup"],
        [196, "Teminite & Jonah Hitchens", "Electroctopi x Sesh The Seven Seas", "Mashup"], [773, "Teminite & Starr Chen", "Unstoppable x Fireflies", "Mashup"],
        [1142, "Teminite (& RIOT?)", "ID x Sail Away", "Mashup"], [1700, "Teminite", "Thundering Typhoons"]];
    const got = (text) => parseTracklist(text).songs.map((item) => [item.Time, item.Artist, item.Title, item.Additional].filter((v) => v !== undefined));
    assert.deepStrictEqual(got(list), want);
    assert.deepStrictEqual(got(list.replace(/\[([\d:]+)\]\(\S+\)/g, "$1")), want); // the same without links
    assert.strictEqual(parseTracklist(list).skipped, 0);
});

test("a name in the text field reads back as the same song", () => {
    for (const song of [{ Artist: "A & B", Title: "One x Two", Additional: "Mashup" }, { Artist: "", Title: "ID" }, { Artist: "deadmau5", Title: "Strobe (Club Edit)" }]) {
        assert.deepStrictEqual(readName(nameOf(song)), song);
    }
});
