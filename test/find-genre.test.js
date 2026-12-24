// Run with: node --test test/find-genre.test.js
const test = require("node:test");
const assert = require("node:assert");
const { findGenre, searchWikis, namesIn, isSamePage } = require("../find-genre.js");
const { matchGenre } = require("../genre-picker.js");

const KNOWN = ["Default", "Trap", "DNB", "House", "Electro", "HardDance", "GlitchHop", "NuDisco", "FutureBass", "Trance", "Dubstep", "Drumstep", "Electronic", "Techno", "Breaks", "Garage"];

// Shaped like the answers of monstercat.fandom.com
const page = (index, title, box) => ({ index, title, revisions: [{ slots: { main: { content: box } } }] });
const PAGES = [
    page(4, "Pegboard Nerds", "{{Infobox Artist\n|Genres = *{{GenreList|Trap}}\n}}"),
    page(2, "Hero (Pegboard Nerds)", "{{Infobox Remix\n|Name = Hero\n|Artist = [[Elizaveta]]\n|Remixer = [[Pegboard Nerds]]\n|Genre = [[Hard Dance]]\n|Community Genre = *[[Hardstyle]]\n*[[Dubstep]]\n|BPM = 150\n}}"),
    page(1, "Hero (Stonebank Remix)", "{{Unpublished}}\n{{Infobox_Remix\n|Artist=[[Pegboard Nerds]]\n|Featuring=[[Elizaveta]]\n|Remixer=[[Stonebank]]\n|Genre=[[Electro]]\n}}"),
    page(3, "Hero", "{{disambig}}\n*[[Hero (Grabbitz)]]")
];
const wiki = (pages) => async (url) => ({ query: { pages: url.includes("monstercat") ? pages : [] } });

test("the wiki gives the genre of exactly this version", async () => {
    const names = (song) => searchWikis(song, wiki(PAGES));
    assert.deepStrictEqual(await names({ artist: "Pegboard Nerds", title: "Hero (feat. Elizaveta)" }), ["Hard Dance", "Hardstyle", "Dubstep"]);
    assert.deepStrictEqual(await names({ artist: "Pegboard Nerds", title: "Hero", additional: "Stonebank Remix" }), ["Electro"]);
    assert.deepStrictEqual(await names({ artist: "Pegboard Nerds", title: "Hero", additional: "Jalmaan Flip" }), []);
    assert.deepStrictEqual(await names({ artist: "Somebody", title: "Hero" }), []);
    assert.deepStrictEqual(await names({ artist: "Pegboard Nerds", title: "Hero", additional: "Extended Mix" }), ["Hard Dance", "Hardstyle", "Dubstep"]);
    await assert.rejects(searchWikis({ artist: "A", title: "B" }, async () => { throw new Error("blocked"); }));
});

test("genre fields are read in all their forms", () => {
    assert.deepStrictEqual(namesIn("[[Hardcore|Happy Hardcore]]"), ["Happy Hardcore", "Hardcore"]);
    assert.deepStrictEqual(namesIn("{{Icon|Site}} {{Genre|House}}<br>\n{{Icon|SC}} {{Subgenre|House|Electro House}}"), ["House", "Electro House", "House"]);
    assert.deepStrictEqual(namesIn("Drum & Bass"), ["Drum & Bass"]);
    assert.ok(isSamePage({ artist: "Rogue", title: "Gunpoint", additional: "VIP" }, "Gunpoint VIP", { artist: "[[Rogue]]" }));
});

test("names from elsewhere become genres of this website", () => {
    const pairs = {
        "Happy Hardcore": "HardDance", "UK Hardcore": "HardDance", "Drum & Bass": "DNB", "drum and bass": "DNB", "Melodic Drumstep": "Drumstep", "Glitch Hop / 110BPM": "GlitchHop",
        "Electro House": "Electro", "Progressive House": "House", "Psytrance": "Trance", "Hybrid Trap": "Trap", "Indie Dance": "NuDisco", "UK Garage": "Garage",
        "Dance": "Electronic", "EDM": "Electronic", "Synthwave": "Electronic", "Rock": "", "Garage Rock": "", "Post-Hardcore Punk": "", "Hip-Hop/Rap": "", "Pop": ""
    };
    for (const [name, genre] of Object.entries(pairs)) assert.strictEqual(matchGenre(name, KNOWN), genre, name);
});

test("the search goes from votes to wiki, artist and web, and ends at Electronic", async () => {
    const run = async ({ guess = { genre: "", from: "" }, pages = [], genres = [], song = { artist: "Pegboard Nerds", title: "Hero" } }) => {
        const original = globalThis.fetch;
        globalThis.fetch = async (url) => new Response(JSON.stringify(url.startsWith("./api/genre") ? { guess } : await wiki(pages)(url)));
        try {
            return await findGenre(song, KNOWN, async () => ({ genres }));
        } finally {
            globalThis.fetch = original;
        }
    };
    assert.strictEqual(await run({ guess: { genre: "Trap", from: "song" }, pages: PAGES }), "Trap");
    assert.strictEqual(await run({ guess: { genre: "Trap", from: "artist" }, pages: PAGES }), "HardDance");
    assert.strictEqual(await run({ guess: { genre: "Trap", from: "artist" }, genres: ["dubstep"] }), "Trap");
    assert.strictEqual(await run({ genres: ["electronic", "melodic dubstep"] }), "Dubstep");
    assert.strictEqual(await run({ genres: ["Dance"] }), "Electronic");
    assert.strictEqual(await run({}), "Electronic");
    assert.strictEqual(await run({ genres: ["Rock"] }), "");
    assert.strictEqual(await run({ genres: ["dubstep"], song: { artist: "Pegboard Nerds", title: "Hero", additional: "Jalmaan Flip" } }), "Electronic");
});
