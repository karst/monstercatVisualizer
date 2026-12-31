// Mixes: one long file with many songs. A mix keeps them as Songs: [{ Time, Artist, Title, Genre, ... }], in seconds.
// A song with a Genre (or Color) is also a genre switch. Shared by the visualizer, the upload pages and the server.
(function (root) {
    "use strict";
    const { cleanMarkers, DEFAULT_FADE } = typeof module !== "undefined" && module.exports ? require("./genre-markers.js") : root.genreMarkers;
    const MIX_SECONDS = 15 * 60; // from here a file counts as a mix, unless you say otherwise
    const MAX_TIME = 86400;
    const round = (value) => Math.round(value * 100) / 100;
    const text = (value) => (typeof value === "string" ? value.trim().slice(0, 200) : "");

    /** Only what a song in a mix needs, in order of time and with one song per moment. Anything can come in here. */
    function cleanSongs(list) {
        const byTime = new Map();
        for (const item of Array.isArray(list) ? list : []) {
            const time = item && typeof item.Time !== "object" && item.Time !== "" ? round(Number(item.Time)) : NaN;
            if (!(time >= 0 && time <= MAX_TIME) || !text(item.Title)) continue;
            const song = { Time: time, Artist: text(item.Artist), Title: text(item.Title) };
            if (text(item.Additional)) song.Additional = text(item.Additional);
            if (text(item.Genre)) song.Genre = text(item.Genre).slice(0, 100);
            if (/^#[0-9a-f]{6}$/i.test(item.Color)) song.Color = item.Color.toUpperCase();
            if (typeof item.Cover === "string" && item.Cover.length <= 2000 && /^https:\/\/[^\s"'<>\\]+$/.test(item.Cover)) {
                song.Cover = item.Cover;
                if (/^https:\/\/(music|itunes)\.apple\.com\/[^\s"'<>]+$/.test(item.CoverLink)) song.CoverLink = item.CoverLink;
            }
            byTime.set(time, song);
        }
        return [...byTime.values()].sort((a, b) => a.Time - b.Time);
    }

    /** What you chose, or else the length decides. duration may be unknown. */
    const isMix = (item, duration) => (item && typeof item.Mix === "boolean" ? item.Mix : duration >= MIX_SECONDS || Boolean(item && item.Songs && item.Songs.length));

    /** The songs that count: none when it is not a mix (any more). */
    const songsOf = (item) => (item && item.Mix !== false && item.Songs) || [];

    /** The number of the song that is playing, -1 before the first one. */
    function songAt(songs, time) {
        let index = -1;
        while (index + 1 < songs.length && songs[index + 1].Time <= time) index++;
        return index;
    }

    /** All genre switches: those of the songs in the mix, and the ones that were added by hand. */
    function allMarkers(item) {
        const fromSongs = songsOf(item).filter((song) => song.Genre || song.Color)
            .map(({ Time, Genre, Color }) => ({ Time, Genre, Color, Fade: DEFAULT_FADE }));
        const own = (item && item.Markers) || [];
        return fromSongs.length ? cleanMarkers([...fromSongs, ...own]) : own;
    }

    const CLOCK = "(?:\\d{1,2}:)?\\d{1,3}:\\d{2}(?:[.,]\\d{1,2})?";
    const START = new RegExp(`^(?:\\d{1,3}[.)]\\s+|[-*•#]\\s*)?[[(]?(${CLOCK})[\\])]?(?![\\d:])`);
    const END = new RegExp(`[[(]?(?<![\\d:])(${CLOCK})[\\])]?$`);
    const seconds = (clock) => clock.replace(",", ".").split(":").reduce((total, part) => total * 60 + Number(part), 0);

    /** "A" and "A & B" become "A & B": everyone once. */
    function joinArtists(list) {
        return list.reduce((all, next) => {
            if (!all || next.includes(all)) return next;
            const missing = next.split(/\s*(?:&|,)\s*/).filter((name) => name && !all.toLowerCase().includes(name.toLowerCase()));
            return [all, ...missing].join(" & ");
        }, "");
    }

    /** "Artist - Title [Extra]", or a mashup: "Artist - Title x Artist - Title [Mashup]". Without a dash it is all title. */
    function readName(name) {
        const [, plain, extra] = /^(.*\S)\s*\[([^[\]]+)\]$/.exec(name.trim()) || [null, name.trim(), ""];
        const split = (part) => /^(.+?)\s+[-–—]\s+(.+)$/.exec(part.trim());
        const parts = plain.split(/\s+[x×]\s+(?=\S.*?\s[-–—]\s)/i).map(split);
        const song = parts.length && parts.every(Boolean)
            ? { Artist: joinArtists(parts.map((part) => part[1].trim())), Title: parts.map((part) => part[2].trim()).join(" x ") }
            : split(plain) ? { Artist: split(plain)[1].trim(), Title: split(plain)[2].trim() } : { Artist: "", Title: plain };
        return extra ? { ...song, Additional: extra.trim() } : song;
    }
    /** The other way around, for a text field. */
    const nameOf = (song) => [song.Artist, song.Title].filter(Boolean).join(" - ") + (song.Additional ? ` [${song.Additional}]` : "");

    /** One line per song: times that are links (copied from YouTube), and lists without line breaks. */
    function toLines(list) {
        const lines = String(list || "").replace(new RegExp(`\\[(${CLOCK})\\]\\(\\s*<?https?:[^)\\s]*\\)`, "g"), "\n$1 ").split(/\r?\n/);
        const every = new RegExp(`\\s+(?=[[(]?${CLOCK}[\\])]?\\s)`, "g");
        return lines.flatMap((line) => (START.test(line.trim()) && (line.match(every) || []).length > 1 ? line.trim().split(every) : [line]));
    }

    /** Reads a pasted tracklist: a time in front of every song, or behind it. skipped: lines without a time or name. */
    function parseTracklist(list) {
        const songs = [];
        let skipped = 0;
        for (const raw of toLines(list)) {
            const line = raw.trim();
            if (!line) continue;
            const found = START.exec(line) || END.exec(line);
            const rest = found && line.replace(found[0], "")
                .replace(/^\s*(?:[-–—|:.]\s*)?(?:[-–—]?\s*[[(]?(?:\d{1,2}:)?\d{1,3}:\d{2}[\])]?\s*[-–—|:]?\s*)?/, "") // "0:00 - 4:12 Artist": the end time
                .replace(/^\d{1,3}[.)]\s+/, "").replace(/\s*[-–—|]\s*$/, "").trim();
            if (!rest) { skipped++; continue; }
            songs.push({ Time: seconds(found[1]), ...readName(rest) });
        }
        return { songs: cleanSongs(songs), skipped };
    }

    // In a link: "252_DNB_Artist~Title~VIP*418.5_.FF8800_Artist~Title". Covers would make it far too long.
    const pack = (value) => String(value || "").replace(/[*_~%]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
    const unpack = (value) => String(value || "").replace(/%(2A|5F|7E|25)/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
    const packSongs = (songs) => cleanSongs(songs).map((item) => [
        item.Time, item.Color ? `.${item.Color.slice(1)}` : pack(item.Genre),
        [item.Artist, item.Title, item.Additional].map(pack).join("~").replace(/~$/, "")
    ].join("_")).join("*");
    const unpackSongs = (value) => cleanSongs(String(value || "").split("*").map((part) => {
        const [time, look = "", names = ""] = part.split("_");
        const [Artist, Title, Additional] = names.split("~").map(unpack);
        return { Time: time, Artist, Title, Additional, ...(look.startsWith(".") ? { Color: `#${look.slice(1)}` } : { Genre: unpack(look) }) };
    }));

    const api = { MIX_SECONDS, cleanSongs, isMix, songsOf, songAt, allMarkers, readName, nameOf, parseTracklist, packSongs, unpackSongs };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.mixSongs = api;
})(typeof window !== "undefined" ? window : globalThis);
