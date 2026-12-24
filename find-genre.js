// Finds the genre of a song. In this order: votes on this site, the music wikis on Fandom, other songs of the artist,
// and MusicBrainz and iTunes. Electronic music without a known subgenre becomes "Electronic".
(function (root) {
    "use strict";
    const WIKIS = ["monstercat", "nocopyrightsounds"];
    const FIELDS = ["genre", "community genre", "subgenre(s)"]; // the label's own choice comes first
    const { matchGenre, isElectronic } = typeof require === "function" ? require("./genre-picker") : root;

    const words = (text) => String(text || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const withoutGuests = (text) => String(text || "").replace(/\s*[([]\s*(feat|ft|with)\b[^)\]]*[)\]]/gi, "").replace(/\s(feat|ft)\.?\s.*$/i, "");
    const withoutLength = (text) => text.replace(/[([]?\b(original|extended|radio|album|club)\s+(mix|edit|version)\b[)\]]?/gi, "");
    const splitArtists = (text) => withoutGuests(text).split(/\s*(?:,|&|\+|\bvs\.?\s|\bx\s|\band\s)\s*/i).map(words).filter(Boolean);

    /** The fields of the box at the top of a wiki page, by name in lower case. */
    function readInfobox(text) {
        const box = /\{\{\s*infobox[ _](?:song|remix)\b([\s\S]*)/i.exec(text);
        const fields = {};
        if (!box) return fields;
        const parts = box[1].split(/\n\s*\|\s*([^=|\n\]}]{1,40}?)\s*=/);
        for (let i = 1; i < parts.length; i += 2) fields[parts[i].toLowerCase()] = parts[i + 1].trim();
        return fields;
    }

    /** "[[House|Electro House]]" and "{{Subgenre|House|Electro House}}" give Electro House, then House. */
    function namesIn(value) {
        const names = [];
        for (const match of String(value || "").matchAll(/\[\[([^\]]+)\]\]|\{\{\s*(?:sub)?genre(?:list)?\s*\|([^}]+)\}\}/gi)) {
            const parts = (match[1] || match[2]).split("|").map((part) => part.trim()).filter((part) => part && !part.includes("="));
            names.push(...parts.slice(1), parts[0]);
        }
        return names.length ? names : String(value || "").replace(/\{\{[^}]*\}\}|<[^>]*>|\*/g, " ").split(/[,/\n]/).map((part) => part.trim()).filter(Boolean);
    }

    /** Is this page about exactly this song, and this version of it? */
    function isSamePage(song, title, fields) {
        const people = ` ${words([fields.artist, fields.remixer, fields.featuring].join(" , "))} `;
        if (!splitArtists(song.artist).some((name) => people.includes(` ${name} `))) return false;
        const wanted = words(withoutLength(withoutGuests(`${song.title} ${song.additional || ""}`)));
        if (words(title) === wanted) return true;
        // "Hero (Pegboard Nerds)": the name is only there to tell songs with the same title apart
        const named = /^(.*)\(([^()]*)\)$/.exec(title);
        return Boolean(named) && words(named[1]) === wanted && splitArtists(named[2]).every((name) => people.includes(` ${name} `));
    }

    /** All genre names that a wiki has for a song, best first. */
    function namesFromPages(song, pages) {
        for (const page of [...pages].sort((a, b) => a.index - b.index)) {
            const fields = readInfobox(page.revisions?.[0]?.slots?.main?.content || "");
            if (isSamePage(song, page.title, fields)) return FIELDS.flatMap((name) => namesIn(fields[name]));
        }
        return [];
    }

    /** getJson gets an address and returns the data. Throws when no wiki could be reached. */
    async function searchWikis(song, getJson) {
        const search = `${withoutGuests(song.artist)} ${withoutLength(withoutGuests(`${song.title} ${song.additional || ""}`))}`.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const query = new URLSearchParams({
            action: "query", format: "json", formatversion: 2, origin: "*", generator: "search", gsrsearch: search, gsrlimit: 6,
            prop: "revisions", rvprop: "content", rvslots: "main", rvsection: 0
        });
        const answers = await Promise.allSettled(WIKIS.map((wiki) => getJson(`https://${wiki}.fandom.com/api.php?${query}`)));
        if (answers.every((answer) => answer.status === "rejected")) throw answers[0].reason;
        return answers.flatMap((answer) => namesFromPages(song, answer.value?.query?.pages || []));
    }

    /** The first name that is a genre of this website and more precise than "Electronic". */
    const pick = (names, known) => names.map((name) => matchGenre(name, known)).find((genre) => genre && genre !== "Electronic") || "";

    async function getJson(url) {
        const response = await fetch(url, { signal: AbortSignal.timeout(8000), referrerPolicy: "no-referrer" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }

    /**
     * For the browser. song: { artist, title, additional }, known: the genres of this website,
     * web: a function that returns the answer of /api/lookup. Returns "" for music that is not electronic.
     */
    async function findGenre(song, known, web) {
        const query = new URLSearchParams({ artist: song.artist, title: song.title, additional: song.additional || "" });
        const { guess } = await getJson(`./api/genre?${query}`).catch(() => ({}));
        if (guess && guess.from === "song" && known.includes(guess.genre)) return guess.genre;

        const names = await searchWikis(song, getJson)
            .catch(() => getJson(`./api/wiki?${query}`).then((data) => data.genres)) // the server tries it when the browser cannot
            .catch(() => []);
        const fromWiki = pick(names, known);
        if (fromWiki) return fromWiki;
        if (guess && guess.genre && known.includes(guess.genre)) return guess.genre;

        const { genres = [] } = await web().catch(() => ({})) || {};
        // A remix often has another genre than the song it was made from
        const isRemix = /\b(remix|flip|bootleg|rework|refix|edit)\b/i.test(withoutLength(`${song.title} ${song.additional || ""}`));
        const fromWeb = isRemix ? "" : pick(genres, known);
        if (fromWeb) return fromWeb;
        const all = [...names, ...genres];
        return known.includes("Electronic") && (!all.length || all.some(isElectronic)) ? "Electronic" : "";
    }

    const api = { findGenre, searchWikis, readInfobox, namesIn, isSamePage };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else Object.assign(root, api);
})(typeof window !== "undefined" ? window : globalThis);
