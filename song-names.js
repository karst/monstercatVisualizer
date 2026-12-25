// Turns the names that music sites use into artist, title and additional text.
(function (root) {
    "use strict";
    const VERSION = /\b(remix|flip|vip|edit|mix|bootleg|rework|refix|cover|version|remaster(ed)?|instrumental|acoustic|mashup|dub|demo|live(?=$| (at|in|from|on|version|session)\b))\b/i;
    const JUNK = /\s*[([][^()[\]]*\b(official|lyrics?|audio|video|visuali[sz]er|release|premiere|free (download|dl)|out now|hd|hq|4k|m\/?v)\b[^()[\]]*[)\]]/gi;
    // What streaming services put behind a dash: "Song - From the film", "Song - Mono"
    const REMARK = /^(from |mono\b|stereo\b|single\b|bonus\b|deluxe\b|radio\b|original\b|pt\.?\s*\d|part\s*\d|interlude\b|intro\b|outro\b|feat\.?\s|ft\.?\s)/i;
    const DASH = /\s+[-–—]\s+/;

    /** Moves "(X Remix)" or "- X Remix" at the end of a title to the additional text. */
    function splitVersion(title) {
        const match = /^(.+?)\s*(?:[([]([^()[\]]+)[)\]]|\s[-–—]\s([^-–—()[\]]+))$/.exec(title);
        const extra = match && (match[2] || match[3]).trim();
        return extra && VERSION.test(extra) ? { title: match[1].trim(), additional: extra } : { title, additional: "" };
    }

    // "Slippy Official" and "SLIPPY" are the same name
    const plain = (text) => ` ${String(text).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
    const nameOf = (user) => plain(user).replace(/ (official|music|musik|records|recordings|tv|dj|hq|uk|us|nl)(?= )/g, "").trim();
    const withoutVersion = (text) => { const { title } = splitVersion(text); return title; };

    /** Is this user one of the artists in "A, B & C feat. D"? */
    const isArtist = (text, user) => plain(withoutVersion(text)).trim() === user
        || withoutVersion(text).split(/\s*(?:,|&|\+|\/|\bx\b|\bvs\.?|\band\b|\bfeat\.?|\bft\.?)\s*/i).some((name) => plain(name).trim() === user || nameOf(name) === user);

    /**
     * "Artist - Title (X Remix)", or the other way around. The name of the uploader helps to see which is which.
     * certain: false when nothing in the text shows the order.
     */
    function splitNames(first, second, uploader) {
        const user = nameOf(uploader);
        const normal = { artist: first, title: second };
        const turned = { artist: second, title: first };
        if (user && isArtist(first, user)) return { ...normal, certain: true };
        if (user && isArtist(second, user)) return { ...turned, certain: true };
        // A remix or flip is behind the title
        const extra = [first, second].map((text) => splitVersion(text).additional);
        if (extra[1]) return { ...normal, certain: true };
        if (extra[0]) return { ...turned, certain: true };
        return { ...normal, certain: false };
    }

    /**
     * song: { title, artist, site }. On video sites and SoundCloud, "artist" is the uploader and the title often holds everything:
     * "[DnB] - Artist - Title [Label Release]". Music Assistant does not tell which site a song is from.
     * others: names that are possible too, best first. A search on the web can tell which one exists.
     */
    function tidySong(song) {
        const text = (value) => String(value || "").replace(/\s+/g, " ").trim().slice(0, 200);
        let artist = text(song.artist).replace(/ - Topic$/, "").replace(/VEVO$/, "").trim();
        let title = text(song.title);
        let genre = "";
        let others = [];
        const uploads = /^(www\.)?(youtube|soundcloud)\.com$/.test(song.site);
        if (uploads || song.site === "music-assistant") {
            const tag = /^\[([^\]]+)\]\s*[-–—:]?\s*/.exec(title);
            if (tag && tag[0].length < title.length) {
                genre = tag[1];
                title = title.slice(tag[0].length);
            }
            title = title.replace(JUNK, "").replace(/\s*[|｜].*$/, "").trim() || title;
            const parts = title.split(DASH);
            const last = parts[parts.length - 1];
            const isRemark = parts.length === 2 && !isArtist(parts[0], nameOf(artist)) && !/[([]/.test(last) && (VERSION.test(last) || REMARK.test(last));
            if (parts.length > 1 && !isRemark) {
                const uploader = artist;
                const whole = title;
                const rest = parts.slice(1).join(" - ");
                // With more dashes only the usual order makes sense
                const found = parts.length === 2 ? splitNames(parts[0], rest, uploader) : { artist: parts[0], title: rest, certain: true };
                ({ artist, title } = found);
                if (!found.certain) {
                    // A streaming service can have a title with a dash in it
                    if (!uploads && uploader) others.push({ artist: uploader, title: whole });
                    others.push({ artist: title, title: artist });
                }
            }
        }
        const result = { artist, genre, ...splitVersion(title) };
        others = others.map((item) => ({ artist: item.artist, genre, ...splitVersion(item.title) }));
        return others.length ? { ...result, others } : result;
    }

    /** The two text lines under the artist. A short remix or flip goes behind the title when "Joined" is set. */
    function titleLines(song) {
        const title = song.Title || "";
        const additional = song.Additional || "";
        const joined = `${title} (${additional})`;
        return song.Joined && additional && joined.length <= 42 ? { title: joined, additional: "" } : { title, additional };
    }

    const api = { tidySong, titleLines };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else Object.assign(root, api);
})(typeof window !== "undefined" ? window : globalThis);
