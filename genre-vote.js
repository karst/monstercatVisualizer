// "Genre" in the menu: changes the genre of the song that is playing.
// That is only a preview. "Place vote" sends it in, and three matching votes change it for everyone.
(() => {
    "use strict";
    const el = (id) => document.getElementById(id);
    const select = el("genreSelect");
    const status = el("genreStatus");
    const voteBtn = el("genreVoteBtn");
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
        // After a marker (marker-editor.js) the song goes on in another genre; the list stays about the song itself
        const current = currentGenre();
        const now = el("genreNow");
        now.hidden = !(song.Markers && song.Markers.length); // also there before the first switch, so that nothing moves
        now.textContent = current.Color ? "Custom" : current.Genre === "Default" ? "Not set" : current.Genre;
        now.title = `Now: ${now.textContent}`;
        now.style.setProperty("--colour", colorOf(current));
        unlockBtn.hidden = !(admin.active && info && info.locked && !song.Color);
        if (shownFor !== song.Audio) {
            shownFor = song.Audio;
            info = null;
            unlockBtn.hidden = true;
            say("");
            load();
        }
        showVoteButton();
    }

    const isFixed = (item) => Boolean(info && info.locked) || Boolean(item.Color) || Boolean(picked.get(item.Audio)?.fixed);

    /** There is something to vote for when you chose another genre, or changed your mind after voting. */
    function showVoteButton() {
        const genre = select.value;
        const before = picked.has(song.Audio) ? picked.get(song.Audio).was : song.Genre || "Default";
        const mine = info ? info.mine : "";
        const named = Boolean(song.Artist && song.Title);
        const different = isOwn() ? mine !== genre && genre !== "Default" : mine ? mine !== genre : genre !== before;
        voteBtn.textContent = admin.active ? "Set for everyone" : "Place vote";
        voteBtn.hidden = !named || !info || genre === CUSTOM || !different || (!admin.active && isFixed(song));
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

    // Choosing a genre only shows its colour, here and now
    select.addEventListener("change", () => {
        const genre = select.value;
        if (genre === CUSTOM) return;
        select.blur(); // lets the menu fade out again
        if (isOwn()) {
            window.ownLinks.setGenre(genre);
            say("");
            return show();
        }
        const first = picked.get(song.Audio) || { was: song.Genre || "Default", fixed: Boolean(song.Color) };
        if (genre === first.was && !first.fixed) picked.delete(song.Audio);
        else picked.set(song.Audio, { ...first, genre });
        song.Genre = genre;
        song.Color = undefined;
        changeColor(song); // also calls show()
        if (!picked.has(song.Audio)) say("");
        else if (isFixed(song) && !admin.active) say("Only you see this. The admin chose the genre of this song.");
        else say("Only you see this now.");
    });

    voteBtn.addEventListener("click", async () => {
        const item = song;
        const genre = select.value;
        voteBtn.blur();
        voteBtn.disabled = true;
        const id = ++requests;
        try {
            const result = await send(item, { genre });
            if (id !== requests || song.Audio !== item.Audio) return;
            info = result;
            const name = genre === "Default" ? "Not set" : genre;
            if (result.changed) {
                picked.delete(item.Audio);
                say(result.locked ? "Changed for everyone." : `${name} has enough votes: it changed for everyone. Thanks!`);
            } else if (result.leading && result.leading.genre === genre) {
                say(`Thanks! ${name} has ${result.leading.votes} of ${result.needed} votes.`);
            } else {
                say("Thanks for your vote!");
            }
            show();
        } catch (err) {
            if (id === requests) say(err.message, true);
        } finally {
            voteBtn.disabled = false;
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
            changeColor(song);
        }
    });
    document.addEventListener("songcolour", show);
    document.addEventListener("admin", show);

    show();
})();
