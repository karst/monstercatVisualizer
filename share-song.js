// "Share song": a link that opens the visualizer with the song that is playing.
// Everything is in the part of the link behind the #, which browsers do not send along: the server never sees or stores it.
(function (root) {
    "use strict";
    const { packMarkers, unpackMarkers } = typeof module !== "undefined" && module.exports ? require("./genre-markers.js") : root.genreMarkers;
    const { packSongs, unpackSongs } = typeof module !== "undefined" && module.exports ? require("./mix-songs.js") : root.mixSongs;
    const NO_COVER = "./cover/mcat.png";
    const RELAY = "./api/stream?src=";
    const RELAYED = /^https:\/\/((drive|docs)\.google|(www\.)?dropbox)\.com\//; // the same sites as in links.js
    const HTTPS = /^https:\/\/[^\s"<>\\]+$/;
    const APPLE = /^https:\/\/(music|itunes)\.apple\.com\/[^\s"'<>]+$/;
    const MAX_TEXT = 200;
    const MAX_LINK = 2000;

    const isLink = (value) => value.length <= MAX_LINK && HTTPS.test(value);
    const isUpload = (value) => value.length <= MAX_LINK && /^\.\/audio\/[^\\]+$/.test(value) && !value.includes("..");

    /** The link to the song itself, or "" for sound that has none (a shared tab, Music Assistant). */
    function sourceOf(song) {
        let source = String((song && song.Audio) || "");
        if (source.startsWith(RELAY)) {
            try { source = decodeURIComponent(source.slice(RELAY.length)); } catch (_) { return ""; }
        }
        if (/^https:/.test(source)) {
            try { source = new URL(source).href; } catch (_) { return ""; } // spaces and quotes become %20 and so on
        }
        return isLink(source) || isUpload(source) ? source : "";
    }

    /** The part of the link behind the site, "" when this song cannot be shared. */
    function shareHash(song) {
        const source = sourceOf(song);
        if (!source) return "";
        const cover = String(song.Cover || "");
        const fields = {
            title: song.Title, artist: song.Artist, additional: song.Additional,
            genre: song.Genre === "Default" ? "" : song.Genre, colour: song.Color,
            cover: isLink(cover) ? cover : cover.startsWith("data:") ? "file" : "", // one from inside the file is too large for a link
            credit: isLink(cover) ? song.CoverLink : "",
            markers: packMarkers(song.Markers),
            mix: typeof song.Mix === "boolean" ? (song.Mix ? "yes" : "no") : "",
            songs: packSongs(song.Songs),
            song: source // last, because some apps leave a dot at the end out of the link
        };
        return `#${new URLSearchParams(Object.entries(fields).filter(([, value]) => value))}`;
    }

    /** The song in a link, null when there is none. Anyone can make such a link, so only take what a song needs. */
    function readHash(hash) {
        const fields = new URLSearchParams(String(hash || "").replace(/^#/, ""));
        const field = (name) => (fields.get(name) || "").trim();
        const text = (name) => field(name).slice(0, MAX_TEXT);
        const source = field("song");
        if (!isLink(source) && !isUpload(source)) return null;
        const markers = unpackMarkers(field("markers"));
        const songs = unpackSongs(field("songs"));
        const mix = { yes: true, no: false }[field("mix")];
        return {
            Artist: text("artist"), Title: text("title") || "Unknown title", Additional: text("additional") || false,
            Audio: RELAYED.test(source) ? RELAY + encodeURIComponent(source) : source,
            Cover: isLink(field("cover")) ? field("cover") : NO_COVER,
            Genre: text("genre") || "Default",
            Color: /^#[0-9a-f]{6}$/i.test(field("colour")) ? field("colour").toUpperCase() : undefined,
            CoverLink: APPLE.test(field("credit")) ? field("credit") : undefined,
            coverInFile: field("cover") === "file",
            ...(markers.length ? { Markers: markers } : {}),
            ...(mix === undefined ? {} : { Mix: mix }),
            ...(songs.length ? { Songs: songs } : {})
        };
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { shareHash, readHash };
        return;
    }

    // ---- In the page ----

    const isTv = /^\/tv\/?$/.test(location.pathname);
    const shareSong = { opening: !isTv && readHash(location.hash) !== null }; // audio.js then leaves the start to this file
    root.shareSong = shareSong;
    if (isTv) return;

    window.addEventListener("DOMContentLoaded", () => {
        const el = (id) => document.getElementById(id);
        const button = el("shareSongBtn");
        const saveBtn = el("saveSongBtn");
        const own = window.songLinks; // from links.js
        const inList = (audio) => songList.find((item) => item.Audio && own.fileKey(item.Audio) === own.fileKey(audio));
        let received = null; // the song that came in with a link, while it plays
        let labelTimer = null;
        let messageTimer = null;
        let startTimer = null;

        function say(text) {
            el("shareMessage").textContent = text;
            clearTimeout(messageTimer);
            messageTimer = setTimeout(() => { el("shareMessage").textContent = ""; }, 7000);
        }

        function show() {
            const live = tabShare.active || window.liveSource;
            const source = live ? "" : sourceOf(song);
            button.hidden = !source;
            el("shareNote").hidden = !/^https:/.test(source) || Boolean(inList(song.Audio));
            saveBtn.hidden = !source || !received || received !== song.Audio || Boolean(inList(received)) || own.isSaved(received);
            el("shareRow").hidden = el("shareNote").hidden && saveBtn.hidden;
        }

        // ---- Sending ----

        async function copy(link) {
            try {
                await navigator.clipboard.writeText(link);
                return true;
            } catch (_) { /* only works on https; the old way works everywhere */ }
            const field = document.createElement("textarea");
            field.value = link;
            field.style.cssText = "position: fixed; opacity: 0;";
            document.body.append(field);
            field.select();
            const copied = document.execCommand("copy");
            field.remove();
            return copied;
        }

        button.addEventListener("click", async () => {
            button.blur(); // lets the menu fade out again
            const hash = shareHash(song);
            if (!hash) return;
            const link = new URL("./", location.href).href + hash;
            const title = trackLabel(song);
            if (navigator.share && matchMedia("(pointer: coarse)").matches) {
                try {
                    return await navigator.share({ title, url: link });
                } catch (err) {
                    if (err.name === "AbortError") return; // closed without choosing
                }
            }
            if (!await copy(link)) return window.prompt("Copy this link:", link);
            button.textContent = "Link copied";
            clearTimeout(labelTimer);
            labelTimer = setTimeout(() => { button.textContent = "Share song"; }, 2500);
        });

        saveBtn.addEventListener("click", () => {
            saveBtn.blur();
            own.save(song);
            show();
            say("Saved. You can find it under My links in the track list.");
        });

        // ---- Receiving ----

        const isRunning = () => !audioEl.paused && player.audioCtx.state === "running";
        function begin() {
            player.audioCtx.resume().catch(() => {});
            if (audioEl.paused && audioEl.getAttribute("src")) audioEl.play().catch(() => {});
        }

        /** Most browsers only allow sound after a click. */
        function askForClick() {
            clearInterval(startTimer);
            const from = Date.now();
            startTimer = setInterval(() => {
                const done = isRunning() || !received;
                el("shareStart").hidden = done || Date.now() - from < 1000;
                if (done) clearInterval(startTimer);
            }, 200);
        }
        el("shareStart").addEventListener("click", begin);

        function giveUp() {
            received = null;
            say("The shared song is no longer available. Here is another one.");
            window.getSong();
        }

        async function open() {
            const found = readHash(location.hash);
            if (!found) return;
            const { coverInFile, ...entry } = found;
            const listed = inList(entry.Audio);
            if (!listed && isUpload(entry.Audio)) return giveUp();
            if (!Object.hasOwn(settings.genreColors, entry.Genre)) entry.Genre = "Default";
            const next = listed || entry;
            received = next.Audio;
            el("trackSelect").value = listed ? String(songList.indexOf(listed)) : ""; // not in the list: nothing selected
            askForClick();
            if (listed) await window.playSong(listed);
            else await own.playGuest(entry, coverInFile);
        }

        audioEl.addEventListener("loadstart", () => {
            if (received && song.Audio !== received) received = null;
            // Another song now: a reload should not go back to the shared one
            if (!received && readHash(location.hash)) history.replaceState(null, "", location.pathname + location.search);
            show();
        });
        audioEl.addEventListener("error", () => {
            if (received && song.Audio === received && audioEl.getAttribute("src")) giveUp();
        });
        for (const name of ["tabshare", "livesource", "tracklist", "songcolour"]) document.addEventListener(name, show);
        window.addEventListener("hashchange", open); // a second link in the same tab

        show();
        open();
    });
})(typeof window !== "undefined" ? window : globalThis);
