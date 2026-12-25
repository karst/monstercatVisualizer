// Makes the visualizer a player of Music Assistant (Home Assistant), over Sendspin.
// The server passes the connection on, see music-assistant.js. Only the admin gets the button; a TV gets a pass from the admin's phone.
(() => {
    "use strict";
    const NO_COVER = "./cover/mcat.png";
    const REMEMBER = "musicAssistant"; // a TV picks it up again after a reload
    const el = (id) => document.getElementById(id);
    const button = el("musicBtn");
    const panel = el("musicPanel");
    const isTv = document.body.classList.contains("tv") || /^\/tv\/?$/.test(location.pathname);
    const socketUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/music/stream`;

    let link = null; // the player from sendspin.js
    let output = null; // where its sound enters the visualizer
    let on = false;
    let playing = false;
    let shown = "";
    let count = 0;
    let volumeTimer = null;

    window.liveSource = null; // while music comes from here, the menu and TV mode use this instead of the <audio> element

    async function api(body, query = "") {
        const response = await fetch(`./api/music${query}`, body
            ? { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: response.status });
        return data;
    }

    // ---- What is playing ----

    function coverOf(url) {
        if (!url) return "";
        if (/^https:\/\//.test(url)) return url;
        return `./api/music/cover?src=${encodeURIComponent(url)}`; // inside your home: the server fetches it
    }

    function showSongOf(state) {
        const meta = (state.serverState && state.serverState.metadata) || {};
        const found = meta.title ? tidySong({ title: meta.title, artist: meta.artist || meta.album_artist, site: "music-assistant" })
            : { artist: "Music Assistant", title: "Ready to play", additional: "" };
        const names = [found.artist, found.title, found.additional].join("|");
        const cover = coverOf(meta.artwork_url);
        if (names === shown) {
            // The cover can come a moment later than the names
            if (cover && song && song.fromMusic && song.fromMusic !== cover) {
                song.fromMusic = song.Cover = cover;
                song.CoverLink = undefined;
                showCredit(song);
                switchCover(cover);
                document.dispatchEvent(new Event("livesource"));
            }
            return;
        }
        shown = names;
        window.guestSongs.show({
            Artist: found.artist, Title: found.title, Additional: found.additional || false, Audio: `music:${++count}`,
            Cover: cover || NO_COVER, Genre: "Default", fromMusic: cover || "none"
        }, Boolean(meta.title));
    }

    function changed() {
        button.textContent = on ? "Stop Music Assistant" : "Music Assistant";
        document.dispatchEvent(new Event("livesource"));
    }

    function onState(state) {
        if (!on) return;
        const group = state.groupState && state.groupState.playback_state;
        const now = group ? group === "playing" : state.isPlaying;
        const was = playing;
        playing = now;
        showSongOf(state);
        if (was !== now) changed();
    }

    // ---- The buttons ----

    function command(name, params) {
        try {
            link.sendCommand(name, params);
        } catch (_) { /* Music Assistant does not allow this right now */ }
    }

    const source = {
        get playing() { return playing; },
        get duration() { return ((link && link.trackProgress && link.trackProgress.durationMs) || 0) / 1000; },
        get time() { return ((link && link.trackProgress && link.trackProgress.positionMs) || 0) / 1000; },
        toggle: () => command(playing ? "pause" : "play"),
        next: () => command("next"),
        seek: (seconds) => command("seek", { position_ms: Math.round(seconds * 1000) }),
        /** The slider here and the one in Music Assistant are the same. */
        setVolume(value) {
            clearTimeout(volumeTimer);
            volumeTimer = setTimeout(() => { if (link) { link.setVolume(Math.round(value * 100)); link.setMuted(false); } }, 100);
        }
    };
    const slider = el("outputVolumeSlider");
    function volumeFromServer(volume, muted) {
        slider.value = muted ? 0 : volume / 100;
        document.dispatchEvent(new CustomEvent("livevolume", { detail: Number(slider.value) }));
    }

    // ---- On and off ----

    async function start() {
        if (on) return;
        player.audioCtx.resume().catch(() => {}); // straight away, while the browser still counts this as a click
        const { createPlayer } = await import("./sendspin.js");
        if (on) return;
        if (!link) {
            output = player.audioCtx.createGain();
            link = createPlayer({
                url: socketUrl(),
                clientName: isTv ? "Monstercat Visualizer (TV)" : "Monstercat Visualizer",
                productName: "Monstercat Visualizer",
                manufacturer: "monstercatVisualizer",
                onStateChange: onState,
                onVolumeCommand: volumeFromServer,
                getExternalVolume: () => ({ volume: Math.round(Number(slider.value) * 100), muted: false }),
                reconnect: { baseDelayMs: 1000, maxDelayMs: 15000 }
            }, { context: player.audioCtx, node: output, delay: () => player.soundDelay });
        }
        // The song that was playing makes room
        if (tabShare.active) el("shareTabBtn").click();
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
        on = true;
        playing = false;
        shown = "";
        window.liveSource = source;
        player.connectNode(output);
        link.unlock().catch(() => {});
        try {
            await link.connect();
        } catch (_) {
            stop();
            throw new Error("Music Assistant answers, but this page cannot connect to it. If you use a reverse proxy, turn on WebSockets there.");
        }
        showSongOf({});
        changed();
        remember(true);
    }

    function stop() {
        if (!on) return;
        on = false;
        playing = false;
        window.liveSource = null;
        link.disconnect("user_request");
        player.disconnectStream();
        remember(false);
        changed();
    }
    function remember(value) {
        if (!isTv) return;
        try { value ? localStorage.setItem(REMEMBER, "1") : localStorage.removeItem(REMEMBER); } catch (_) { /* choose it again after a reload */ }
    }

    // Another song or a shared tab takes over
    audioEl.addEventListener("loadstart", stop);
    document.addEventListener("tabshare", () => { if (tabShare.active) stop(); });

    // ---- The panel ----

    const say = (text, isError = false) => {
        el("musicStatus").textContent = text;
        el("musicStatus").classList.toggle("error", isError);
    };
    function showPanel(open) {
        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
    }

    async function connect(work) {
        el("musicConnectBtn").disabled = button.disabled = true;
        try {
            const { address } = await work();
            el("musicAddress").value = address;
            await start();
            showPanel(false);
            document.activeElement.blur(); // lets the menu fade out again
        } catch (err) {
            showPanel(true);
            say(err.message, true);
        } finally {
            el("musicConnectBtn").disabled = button.disabled = false;
        }
    }

    button.addEventListener("click", async () => {
        if (on) {
            stop();
            button.blur();
            window.getSong();
            return;
        }
        if (!panel.hidden) return showPanel(false);
        player.audioCtx.resume().catch(() => {});
        const { address } = await api().catch(() => ({}));
        if (address) {
            el("musicAddress").value = address;
            say("Connecting...");
            return connect(() => api(null, "?check"));
        }
        showPanel(true);
        say("The IP address of Music Assistant in your home network. You only have to do this once.");
        el("musicAddress").focus();
    });
    panel.addEventListener("submit", (event) => {
        event.preventDefault();
        say("Connecting...");
        connect(() => api({ address: el("musicAddress").value }));
    });
    document.addEventListener("admin", () => {
        button.hidden = !admin.active;
        if (!admin.active) showPanel(false);
        if (!admin.active && on && !isTv) { stop(); window.getSong(); }
    });

    // ---- For TV mode (tv.js) ----

    window.musicPlayer = {
        get on() { return on; },
        /** With a pass from the admin's phone. An empty one stops. */
        async use(pass) {
            if (!pass) {
                if (on) { stop(); window.getSong(); }
                return;
            }
            const { address } = await api({ pass });
            if (!address) throw new Error("Set up Music Assistant in the menu of the visualizer first.");
            await api(null, "?check");
            await start();
        },
        /** After a reload the TV goes on where it was. */
        async resume() {
            try { if (!localStorage.getItem(REMEMBER)) return; } catch (_) { return; }
            await api(null, "?check").then(({ allowed }) => (allowed ? start() : remember(false)));
        }
    };
})();
