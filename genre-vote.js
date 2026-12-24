// "Genre" in the menu: changes the genre of the song that is playing.
// You see the colour right away. It counts as a vote, and three matching votes change it for everyone.
(() => {
    "use strict";
    const el = (id) => document.getElementById(id);
    const select = el("genreSelect");
    const status = el("genreStatus");
    const unlockBtn = el("genreUnlockBtn");
    const CUSTOM = "__custom";
    const picked = new Map(); // Audio -> { genre, was }: your own choices, while the list still says something else
    let info = null; // what the server knows about this song
    let shownFor = null;
    let requests = 0;

    const isOwn = () => window.ownLinks.has(song.Audio);

    async function api(options, query = "") {
        const response = await fetch(`./api/genre${query}`, { cache: "no-store", ...options });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Your vote could not be sent.");
        return data;
    }
    const queryFor = (item) => `?${new URLSearchParams({ artist: item.Artist || "", title: item.Title || "", additional: item.Additional || "" })}`;
    const send = (item, extra) => api({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artist: item.Artist, title: item.Title, additional: item.Additional || "", ...extra })
    });

    function say(text, isError = false) {
        status.textContent = text;
        status.hidden = !text;
        status.classList.toggle("error", isError);
    }

    /** Shows the genre of the song that is playing. */
    function show() {
        if (!song || !song.Audio) return;
        const genres = Object.keys(settings.genreColors);
        const options = genres.map((name) => new Option(name === "Default" ? "Not set" : name, name));
        if (song.Color) options.push(new Option("Custom colour", CUSTOM));
        select.replaceChildren(...options);
        select.value = song.Color ? CUSTOM : genres.includes(song.Genre) ? song.Genre : "Default";
        // Your own links always listen to you; for the shared list the admin has the last word
        const fixed = Boolean(info && info.locked) || Boolean(song.Color);
        select.disabled = fixed && !admin.active && !isOwn();
        unlockBtn.hidden = !(admin.active && info && info.locked && !song.Color);
        if (shownFor !== song.Audio) {
            shownFor = song.Audio;
            info = null;
            unlockBtn.hidden = true;
            say("");
            load();
        }
    }

    async function load() {
        const id = ++requests;
        const item = song;
        if (!item.Title) return; // a shared tab without a name yet
        const found = await api({}, queryFor(item)).catch(() => null);
        if (id !== requests || !found) return;
        info = found;
        if ((info.locked || item.Color) && !isOwn()) say("The genre of this song was chosen by the admin.");
        else if (info.leading && !isOwn()) say(`${info.leading.genre} has ${info.leading.votes} of ${info.needed} votes.`);
        show();
    }

    select.addEventListener("change", async () => {
        const item = song;
        const genre = select.value;
        if (genre === CUSTOM) return;
        const own = isOwn();
        if (own) {
            window.ownLinks.setGenre(genre);
        } else {
            if (!admin.active) picked.set(item.Audio, { genre, was: picked.has(item.Audio) ? picked.get(item.Audio).was : item.Genre });
            item.Genre = genre;
            item.Color = undefined;
            changeColor(genre);
        }
        select.blur(); // lets the menu fade out again
        if (!item.Artist || !item.Title) return; // nothing to vote on
        const id = ++requests;
        try {
            const result = await send(item, { genre });
            if (id !== requests) return;
            info = result;
            const name = genre === "Default" ? "Not set" : genre;
            if (result.changed) {
                picked.delete(item.Audio);
                say(result.locked ? "Changed for everyone." : `${name} has enough votes: it changed for everyone. Thanks!`);
            } else if (result.locked) {
                say(own ? "Changed in this browser." : "The genre of this song was chosen by the admin.");
            } else if (result.leading && result.leading.genre === genre) {
                say(`Thanks! ${name} has ${result.leading.votes} of ${result.needed} votes.`);
            } else {
                say("Thanks for your vote!");
            }
            show();
        } catch (err) {
            if (id === requests) say(err.message, true);
        }
    });

    unlockBtn.addEventListener("click", async () => {
        unlockBtn.blur();
        try {
            info = await send(song, { unlock: true });
            say("Visitors can vote on this song again.");
            show();
        } catch (err) {
            say(err.message, true);
        }
    });

    // The shared list has changed: keep your own choices, and recolour the song on screen
    document.addEventListener("tracklist", () => {
        for (const item of songList) {
            const choice = picked.get(item.Audio);
            if (!choice) continue;
            if (item.Genre === choice.was && !item.Color) item.Genre = choice.genre;
            else picked.delete(item.Audio);
        }
        if (!song || isOwn()) return;
        const fresh = songList.find((item) => item.Audio && item.Audio === song.Audio);
        if (fresh && (fresh.Genre !== song.Genre || (fresh.Color || "") !== (song.Color || ""))) {
            song.Genre = fresh.Genre;
            song.Color = fresh.Color;
            shownFor = null; // the votes are different now too
            changeColor(song.Genre, song.Color);
        }
    });
    document.addEventListener("songcolour", show);
    document.addEventListener("admin", show);

    window.genreIndex = {
        guess: (artist, title, additional) => api({}, queryFor({ Artist: artist, Title: title, Additional: additional })).then((data) => data.guess),
        // A genre chosen under "Play from link" counts as a vote too
        vote: (item, genre) => send(item, { genre, vote: true }).catch(() => { /* the song plays anyway */ })
    };
    show();
})();
