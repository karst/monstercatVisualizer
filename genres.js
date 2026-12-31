// The genre index: remembers which genre visitors voted for, and guesses the genre of a new song from that.
const crypto = require("crypto");
const fs = require("fs");

const NEEDED = 3; // votes for the same genre before it changes for everyone
const MAX_SONGS = 5000;
const MAX_VOTES_PER_HOUR = 60; // per visitor

const words = (text) => String(text || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** "Title (VIP)" and "Title" with "VIP" as additional text are the same song. */
const songKey = (song) => `${words(song.Artist)}|${words(`${song.Title} ${song.Additional || ""}`)}`;

const artistsOf = (artist) => String(artist || "").split(/\s*(?:,|&|\+|\bfeat\.?|\bft\.?|\bvs\.?|\bx\b|\band\b)\s*/i).map(words).filter(Boolean);

const count = (votes) => {
    const total = {};
    for (const { genre } of Object.values(votes || {})) total[genre] = (total[genre] || 0) + 1;
    return total;
};

/** The genre with the most votes, or null when there are none or it is a draw. */
function leader(total) {
    const [first, second] = Object.entries(total).sort((a, b) => b[1] - a[1]);
    return first && (!second || first[1] > second[1]) ? { genre: first[0], votes: first[1] } : null;
}

function createGenreIndex({ file, key, now = Date.now }) {
    let songs = {};
    try {
        songs = JSON.parse(fs.readFileSync(file, "utf8")).songs || {};
    } catch (err) {
        // A damaged file is kept aside, so the votes in it are not lost
        if (err.code !== "ENOENT") try { fs.renameSync(file, `${file}.broken`); } catch (_) { /* start empty */ }
    }
    const recent = new Map(); // visitor -> times of the last votes

    function save() {
        const keys = Object.keys(songs);
        if (keys.length > MAX_SONGS) {
            // Forget the oldest songs that nobody has decided on
            const old = keys.filter((k) => !songs[k].genre).sort((a, b) => songs[a].time - songs[b].time);
            for (const k of old.slice(0, keys.length - MAX_SONGS)) delete songs[k];
        }
        fs.writeFileSync(`${file}.tmp`, JSON.stringify({ songs }, null, 1));
        fs.renameSync(`${file}.tmp`, file);
    }

    function entryFor(song) {
        const k = songKey(song);
        songs[k] = songs[k] || { artist: String(song.Artist), title: String(song.Title), additional: song.Additional || "", votes: {} };
        songs[k].time = now();
        return songs[k];
    }

    // Addresses are not stored, only a code that cannot be turned back without the key
    const codeOf = (visitor) => crypto.createHmac("sha256", key).update(`vote ${visitor}`).digest("hex").slice(0, 16);

    function allowed(visitor) {
        const times = (recent.get(visitor) || []).filter((time) => time > now() - 3600000);
        if (times.length >= MAX_VOTES_PER_HOUR) return false;
        recent.set(visitor, [...times, now()]);
        if (recent.size > 10000) recent.delete(recent.keys().next().value);
        return true;
    }

    /** What is known about a song. "current" is the genre it has now for everyone. */
    function state(song, current, visitor) {
        const entry = songs[songKey(song)];
        const total = count(entry && entry.votes);
        const best = leader(total);
        const own = entry && entry.votes[codeOf(visitor)];
        return {
            locked: Boolean(entry && entry.locked),
            mine: own ? own.genre : "",
            leading: best && best.genre !== current ? best : null,
            needed: Math.max(NEEDED, (total[current] || 0) + 1)
        };
    }

    /** One vote per visitor per song; voting again moves it. Returns the genre that has won, or "". */
    function vote(song, genre, current, visitor) {
        if (!allowed(visitor)) throw Object.assign(new Error("That is a lot of votes. Try again in an hour."), { status: 429 });
        const entry = entryFor(song);
        entry.votes[codeOf(visitor)] = { genre, time: now() };
        const total = count(entry.votes);
        const won = !entry.locked && genre !== current && total[genre] >= NEEDED && total[genre] > (total[current] || 0);
        if (won) entry.genre = genre;
        save();
        return won ? genre : "";
    }

    const isMix = (item) => item.Mix === true || Boolean(item.Songs && item.Songs.length);

    /** The admin decides: visitors cannot change it any more until it is unlocked. */
    function decide(song, genre) {
        Object.assign(entryFor(song), { genre, locked: true, votes: {} }, isMix(song) ? { mix: true } : {});
        save();
    }

    function unlock(song) {
        const entry = songs[songKey(song)];
        if (!entry) return;
        delete entry.locked;
        save();
    }

    /** Keeps the votes when a song gets a better title or artist. */
    function rename(from, to) {
        const [a, b] = [songKey(from), songKey(to)];
        if (a === b || !songs[a] || songs[b]) return;
        songs[b] = { ...songs[a], artist: String(to.Artist), title: String(to.Title), additional: to.Additional || "" };
        delete songs[a];
        save();
    }

    /** Guesses a genre: from votes for this song, then from other songs of the artist. */
    function guess(song, list) {
        const real = (genre) => genre && genre !== "Default";
        const says = (genre) => real(genre) && !/^RGB/.test(genre); // a look for one song, it says nothing about the artist. Nor does a mix
        const known = (entry) => entry.genre || (leader(count(entry.votes)) || {}).genre;
        const k = songKey(song);
        const shared = list.find((item) => songKey(item) === k);
        const direct = [shared && shared.Genre, songs[k] && known(songs[k])].find(real);
        if (direct) return { genre: direct, from: "song" };

        // A remix sounds like its remixer: compare that name, for this song and for the others
        const makers = (item) => {
            const remixer = /^(.+?)(?:['’]s)?\s+(?:remix|flip|bootleg|rework|refix|edit)$/i.exec(String(item.Additional || "").trim());
            return remixer && !/^(radio|extended|club|original|vip)$/i.test(remixer[1]) ? artistsOf(remixer[1]) : artistsOf(item.Artist);
        };
        const artists = makers(song);
        const total = {};
        const add = (item, genre) => {
            if (says(genre) && !isMix(item) && makers(item).some((name) => artists.includes(name))) total[genre] = (total[genre] || 0) + 1;
        };
        const listed = new Set(list.map(songKey));
        list.forEach((item) => add(item, item.Genre));
        Object.entries(songs).forEach(([other, entry]) => { if (!listed.has(other)) add({ Artist: entry.artist, Additional: entry.additional, Mix: entry.mix }, known(entry)); });
        const best = leader(total);
        return best ? { genre: best.genre, from: "artist" } : { genre: "", from: "" };
    }

    return { state, vote, decide, unlock, rename, guess };
}

module.exports = { createGenreIndex, songKey };
