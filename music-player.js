// Makes the visualizer a player of your own Music Assistant (Home Assistant), over Sendspin.
// The browser connects to it directly, and the address is only kept in this browser: the server of this site does not get it.
// Browsers that cannot do that (many TVs) can go through the server, see music-assistant.js. That is for the admin only.
(() => {
    "use strict";
    const { readAddress, labelOf, socketOf, hostOf, isHome } = window.musicAddress;
    const NO_COVER = "./cover/mcat.png";
    const ADDRESS = "musicAddress"; // yours, in this browser only
    const REMEMBER = "musicAssistant"; // a TV picks it up again after a reload
    const el = (id) => document.getElementById(id);
    const button = el("musicBtn");
    const panel = el("musicPanel");
    const isTv = /^\/tv\/?$/.test(location.pathname);
    const RELAY = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/music/stream`;
    const secure = location.protocol === "https:";

    const read = (key) => { try { return localStorage.getItem(key) || ""; } catch (_) { return ""; } };
    const write = (key, value) => { try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch (_) { /* only for this visit */ } };

    let link = null; // the player from sendspin.js
    let output = null; // where its sound enters the visualizer
    let on = false;
    let playing = false;
    let shown = "";
    let shownCover = "";
    let count = 0;
    let volumeTimer = null;
    let route = ""; // the address of the connection: straight to Music Assistant, or RELAY
    let canConnect = !secure; // whether this browser can reach a device at home from this site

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

    const isRelayed = () => route === RELAY;
    function coverOf(url) {
        if (!url) return "";
        if (/^https:\/\//.test(url) || !isRelayed()) return url;
        return `./api/music/cover?src=${encodeURIComponent(url)}`; // inside the admin's home: the server fetches it
    }
    const loads = (url) => new Promise((resolve) => {
        const image = new Image();
        image.referrerPolicy = "no-referrer";
        setTimeout(() => resolve(false), 5000);
        image.onload = () => resolve(true);
        image.onerror = () => resolve(false);
        image.src = url;
    });

    /** The cover of Music Assistant when it can be shown. */
    async function addCover(cover) {
        const mine = shown;
        if (!await loads(cover) || shown !== mine || !on || !song.fromMusic) return;
        song.Cover = cover;
        song.CoverLink = undefined;
        showCredit(song);
        switchCover(cover);
        document.dispatchEvent(new Event("livesource"));
    }

    function put(names, cover) {
        window.guestSongs.show({
            Artist: names.artist, Title: names.title, Additional: names.additional || false, Joined: true, Audio: `music:${++count}`,
            Cover: cover, Genre: "Default", fromMusic: true
        }, false);
    }

    function showSongOf(state) {
        const meta = (state.serverState && state.serverState.metadata) || {};
        const found = meta.title ? tidySong({ title: meta.title, artist: meta.artist || meta.album_artist, site: "music-assistant" })
            : { artist: "Music Assistant", title: "Ready to play", additional: "" };
        const key = [meta.artist, meta.title].join("|");
        const cover = coverOf(meta.artwork_url);
        if (key === shown) {
            // The cover can come a moment later than the names
            if (cover && cover !== shownCover) {
                shownCover = cover;
                addCover(cover);
            }
            return;
        }
        shown = key;
        shownCover = cover;
        put(found, NO_COVER);
        if (meta.title) complete(found, cover);
    }

    /** What takes a moment: the cover, the right order of the names, and the genre. */
    async function complete(found, cover) {
        const mine = shown;
        const [names] = await Promise.all([found.others ? window.guestSongs.settleNames(found) : null, cover ? addCover(cover) : null]);
        if (shown !== mine || !on) return;
        if (names && names !== found) put(names, song.Cover);
        window.guestSongs.find(song);
    }

    function changed() {
        button.textContent = on ? "Stop Music Assistant" : "Music Assistant";
        el("musicChangeBtn").hidden = !on;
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

    // ---- Finding the way to Music Assistant ----

    /** What the browser says about reaching devices at home. "" when it does not know this at all. */
    async function permission() {
        for (const name of ["local-network-access", "local-network"]) {
            try { return await navigator.permissions.query({ name }); } catch (_) { /* another name, or not in this browser */ }
        }
        return null;
    }
    const supported = permission().then((state) => { canConnect = canConnect || Boolean(state); showButton(); });

    /** Tries the address. The first time, the browser asks for permission; that can take as long as it takes. */
    async function reach(target) {
        const place = labelOf(target);
        if (secure && !isHome(target)) throw new Error(`Use the IP address in your home network, like 192.168.1.20. ${hostOf(target)} does not work here.`);
        if (!canConnect) throw new Error("This browser cannot connect to devices in your home. Use Chrome or Edge on a computer or an Android phone.");
        const asked = secure ? await permission() : null;
        const blocked = "Your browser blocked it. Click the icon in front of the address of this site, allow access to your local network, and try again.";
        if (asked && asked.state === "denied") throw new Error(blocked);
        if (asked && asked.state === "prompt") say("Your browser asks if this site may reach devices in your network. Choose Allow.");
        await new Promise((resolve, reject) => {
            let socket;
            try { socket = new WebSocket(socketOf(target)); } catch (_) { return reject(new Error("This browser does not allow this connection. Use Chrome or Edge on a computer or an Android phone.")); }
            let timer = null;
            const finish = (error) => { clearTimeout(timer); socket.onopen = socket.onerror = null; socket.close(); error ? reject(error) : resolve(); };
            const nobody = () => finish(new Error(asked && asked.state !== "granted" ? blocked
                : `No Music Assistant found at ${place}. Check the address, and that this device is in the same network.`));
            const count = () => { timer = setTimeout(nobody, 8000); };
            if (!asked || asked.state === "granted") count();
            else asked.onchange = () => { if (asked.state === "granted") count(); };
            socket.onopen = () => finish();
            socket.onerror = nobody;
        });
        return socketOf(target);
    }

    /** Straight to it, or through the server for the admin when the browser cannot do that. */
    async function findRoute(address, relay) {
        try {
            return await reach(readAddress(address));
        } catch (err) {
            if (!relay || err.status === 400) throw err;
            await relay().catch((other) => { throw other.status === 409 ? err : other; });
            return RELAY;
        }
    }

    // ---- On and off ----

    async function start(url) {
        player.audioCtx.resume().catch(() => {}); // straight away, while the browser still counts this as a click
        const { createPlayer } = await import("./sendspin.js");
        if (on) stop();
        if (link) link.destroy();
        route = url;
        const node = player.audioCtx.createGain();
        const mine = link = createPlayer({
            url,
            clientName: isTv ? "Monstercat Visualizer (TV)" : "Monstercat Visualizer",
            productName: "Monstercat Visualizer",
            manufacturer: "monstercatVisualizer",
            onStateChange: (state) => { if (link === mine) onState(state); },
            onVolumeCommand: volumeFromServer,
            getExternalVolume: () => ({ volume: Math.round(Number(slider.value) * 100), muted: false }),
            reconnect: { baseDelayMs: 1000, maxDelayMs: 15000 }
        }, { context: player.audioCtx, node, delay: () => player.soundDelay });
        // The song that was playing makes room
        if (tabShare.active) el("shareTabBtn").click();
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
        on = true;
        playing = false;
        shown = "";
        window.liveSource = source;
        player.connectNode(node);
        link.unlock().catch(() => {});
        try {
            await link.connect();
        } catch (_) {
            stop();
            window.getSong();
            throw new Error(isRelayed() ? "Music Assistant answers, but this page cannot connect to it. If you use a reverse proxy, turn on WebSockets there."
                : "The connection to Music Assistant did not work. Try again.");
        }
        showSongOf({});
        changed();
        if (isTv) write(REMEMBER, "1");
    }

    function stop() {
        if (!on) return;
        on = false;
        playing = false;
        window.liveSource = null;
        link.disconnect("user_request");
        player.disconnectStream();
        write(REMEMBER, "");
        changed();
    }

    // Another song or a shared tab takes over
    audioEl.addEventListener("loadstart", stop);
    document.addEventListener("tabshare", () => { if (tabShare.active) stop(); });

    // ---- The panel ----

    function say(text, isError = false) {
        el("musicStatus").textContent = text;
        el("musicStatus").classList.toggle("error", isError);
    }
    function showPanel(open) {
        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
        el("musicForgetBtn").hidden = !read(ADDRESS);
    }
    function showButton() {
        button.hidden = !(canConnect || admin.active || on);
    }

    async function connect() {
        const address = el("musicAddress").value;
        el("musicConnectBtn").disabled = button.disabled = true;
        showPanel(true);
        say("Connecting...");
        try {
            const url = await findRoute(address, admin.active ? () => api({ address }) : null);
            await start(url);
            write(ADDRESS, labelOf(readAddress(address)));
            showPanel(false);
            document.activeElement.blur(); // lets the menu fade out again
        } catch (err) {
            showPanel(true);
            say(err.message, true);
        } finally {
            el("musicConnectBtn").disabled = button.disabled = false;
        }
    }

    function askAddress() {
        showPanel(true);
        say("Fill in the IP address of your own Music Assistant. It is only saved in this browser.");
        el("musicAddress").focus();
        el("musicAddress").select();
    }

    button.addEventListener("click", async () => {
        if (on) {
            stop();
            showPanel(false);
            button.blur();
            window.getSong();
            return;
        }
        if (!panel.hidden) return showPanel(false);
        player.audioCtx.resume().catch(() => {});
        // The admin may have filled it in before, for the connection through the server
        const address = read(ADDRESS) || (admin.active ? (await api().catch(() => ({}))).address : "") || "";
        el("musicAddress").value = address;
        if (address) connect();
        else askAddress();
    });
    el("musicChangeBtn").addEventListener("click", () => {
        el("musicAddress").value = read(ADDRESS);
        if (panel.hidden) askAddress();
        else showPanel(false);
    });
    el("musicForgetBtn").addEventListener("click", () => {
        write(ADDRESS, "");
        el("musicAddress").value = "";
        if (on) { stop(); window.getSong(); }
        askAddress();
        say("The address is removed from this browser.");
    });
    panel.addEventListener("submit", (event) => {
        event.preventDefault();
        connect();
    });
    document.addEventListener("admin", () => {
        if (!admin.active && on && isRelayed() && !isTv) { stop(); window.getSong(); }
        showButton();
    });
    showButton();

    // ---- For TV mode (tv.js) ----

    window.musicPlayer = {
        get on() { return on; },
        get supported() { return canConnect; },
        /** From a phone: an address, and from the admin's phone also a pass for the server. Nothing means stop. */
        async use(value) {
            if (!value) {
                if (on) { stop(); window.getSong(); }
                return;
            }
            const address = String(value.address || "");
            const url = await findRoute(address, value.pass ? async () => {
                await api({ pass: String(value.pass) });
                await api(null, "?check");
            } : null);
            await start(url);
            write(ADDRESS, labelOf(readAddress(address)));
        },
        /** After a reload the TV goes on where it was. */
        async resume() {
            if (!read(REMEMBER)) return;
            await supported;
            await start(await findRoute(read(ADDRESS), async () => {
                if (!(await api(null, "?check")).allowed) throw new Error("Choose Music Assistant on your phone again.");
            }));
        }
    };
})();
