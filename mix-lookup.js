// Finds the genre and cover of the songs in a mix, one after another. Used by the visualizer and the upload page.
(function (root) {
    "use strict";
    const VERSION = /\b(remix|vip|flip|edit|bootleg|rework|refix|mix)\b/i; // other extras, like [Choir], only get in the way

    /** What to search for. A mashup starts with the song that was already playing, so that one counts. */
    function wantedOf(song) {
        const title = song.Title.split(" x ")[0].trim();
        if (!song.Artist || !title || /^(ID|unknown|unreleased)$/i.test(title)) return null;
        const extra = song.Additional || "";
        return { artist: song.Artist, title, additional: VERSION.test(extra) ? extra : "" };
    }

    async function findOne(wanted, known) {
        let search = null;
        const web = () => (search = search || fetch(`./api/lookup?${new URLSearchParams({ artist: wanted.artist, title: wanted.title })}`)
            .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); }));
        const [genre, found] = await Promise.all([root.findGenre(wanted, known, web).catch(() => ""), web().catch(() => ({}))]);
        return { Genre: genre || undefined, Cover: found.cover || undefined, CoverLink: (found.cover && found.link) || undefined };
    }

    /** found(song, { Genre, Cover, CoverLink }) is called for every song, progress(done, total) in between. Stops when goOn() is false. */
    async function lookupSongs(songs, { known, found, progress = () => {}, goOn = () => true }) {
        const groups = new Map(); // the same song can be in a mix more than once
        for (const song of songs) {
            const key = JSON.stringify(wantedOf(song));
            if (key !== "null") groups.set(key, [...(groups.get(key) || []), song]);
        }
        let done = 0;
        for (const [key, same] of groups) {
            progress(done++, groups.size);
            const result = await findOne(JSON.parse(key), known);
            if (!goOn()) return false;
            for (const song of same) found(song, result);
        }
        return true;
    }

    root.mixLookup = { lookupSongs };
})(window);
