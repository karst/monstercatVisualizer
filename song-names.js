// Turns the names that music sites use into artist, title and additional text.
(function (root) {
    "use strict";
    const VERSION = /\b(remix|flip|vip|edit|mix|bootleg|rework|refix|cover|version|remaster(ed)?|instrumental|acoustic)\b/i;
    const JUNK = /\s*[([][^()[\]]*\b(official|lyrics?|audio|video|visuali[sz]er|release|premiere|free download|out now|hd|hq|4k)\b[^()[\]]*[)\]]/gi;

    /** Moves "(X Remix)" or "- X Remix" at the end of a title to the additional text. */
    function splitVersion(title) {
        const match = /^(.+?)\s*(?:[([]([^()[\]]+)[)\]]|\s[-–—]\s([^-–—]+))$/.exec(title);
        const extra = match && (match[2] || match[3]).trim();
        return extra && VERSION.test(extra) ? { title: match[1].trim(), additional: extra } : { title, additional: "" };
    }

    /** song: { title, artist, site }. On video sites the title often holds everything: "[DnB] - Artist - Title [Label Release]". */
    function tidySong(song) {
        const text = (value) => String(value || "").replace(/\s+/g, " ").trim().slice(0, 200);
        let artist = text(song.artist).replace(/ - Topic$/, "").replace(/VEVO$/, "").trim();
        let title = text(song.title);
        let genre = "";
        if (/^(www\.)?(youtube|soundcloud)\.com$/.test(song.site)) {
            const tag = /^\[([^\]]+)\]\s*[-–—:]?\s*/.exec(title);
            if (tag && tag[0].length < title.length) {
                genre = tag[1];
                title = title.slice(tag[0].length);
            }
            title = title.replace(JUNK, "").replace(/\s*[|｜].*$/, "").trim() || title;
            const parts = title.split(/\s+[-–—]\s+/);
            if (parts.length > 1 && !(parts.length === 2 && VERSION.test(parts[1]) && !/[([]/.test(parts[1]))) {
                artist = parts[0];
                title = parts.slice(1).join(" - ");
            }
        }
        return { artist, genre, ...splitVersion(title) };
    }

    const api = { tidySong };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else Object.assign(root, api);
})(typeof window !== "undefined" ? window : globalThis);
