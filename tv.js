// TV mode, on /tv: no menu, but a code to connect a phone as the remote (see remote.js and rooms.js).
(() => {
    "use strict";
    if (!/^\/tv\/?$/.test(location.pathname)) return;
    const STORAGE = "tvRoom";
    const SHOW_CODE = 12000; // after a key press, while a phone is connected
    const el = (id) => document.getElementById(id);
    const sleepFor = (ms) => new Promise((done) => setTimeout(done, ms));
    document.body.classList.add("tv");

    // ---- On screen ----

    document.body.insertAdjacentHTML("beforeend", `
        <div id="tvStart" hidden>
            <p class="tv-name">Monstercat Visualizer</p>
            <button id="tvStartBtn" type="button">Press OK to start</button>
        </div>
        <div id="tvPair" hidden>
            <div id="tvQr"></div>
            <div>
                <p>Use your phone as the remote</p>
                <p id="tvCode"></p>
                <p class="tv-small">Scan the code, or go to<br><span id="tvAddress"></span></p>
            </div>
        </div>
        <p id="tvMessage" role="status"></p>`);
    el("tvAddress").textContent = `${location.host}/remote`;

    const isRunning = () => (window.liveSource || !audioEl.paused) && player.audioCtx.state === "running";
    let started = false;
    let phones = 0;
    let codeTimer = null;
    let messageTimer = null;
    let message = null;

    function showPair() {
        el("tvPair").hidden = !room || (phones > 0 && !codeTimer);
    }
    function peekCode() {
        clearTimeout(codeTimer);
        codeTimer = setTimeout(() => { codeTimer = null; showPair(); }, SHOW_CODE);
        showPair();
    }
    function say(text) {
        message = { text, time: Date.now() };
        el("tvMessage").textContent = text;
        clearTimeout(messageTimer);
        messageTimer = setTimeout(() => { el("tvMessage").textContent = ""; message = null; tell(); }, 7000);
        tell();
    }

    // Browsers only allow sound after a press on a button
    function begin() {
        player.audioCtx.resume().catch(() => {});
        if (audioEl.paused && audioEl.getAttribute("src")) audioEl.play().catch(() => {});
        document.documentElement.requestFullscreen?.().catch(() => {});
        keepAwake();
    }
    el("tvStartBtn").addEventListener("click", begin);
    function checkStarted() {
        if (started || !isRunning()) return;
        started = true;
        el("tvStart").hidden = true;
        keepAwake();
        tell();
        musicPlayer.resume().catch((err) => say(err.message));
    }
    const startTimer = setInterval(() => {
        checkStarted();
        if (started) clearInterval(startTimer);
    }, 250);
    setTimeout(() => {
        if (started) return;
        el("tvStart").hidden = false;
        el("tvStartBtn").focus();
    }, 1500);

    async function keepAwake() {
        if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen").catch(() => {});
    }
    document.addEventListener("visibilitychange", keepAwake);

    document.addEventListener("keydown", (event) => {
        if (!started) return;
        // Space and the arrow to the right are handled in index.html already
        if (event.key === "Enter" || event.key === "MediaPlayPause") el("playPauseBtn").click();
        else if (event.key === "MediaTrackNext") el("randomTrackBtn").click();
        peekCode();
    });
    document.addEventListener("pointerdown", () => { if (started) peekCode(); });

    audioEl.addEventListener("error", () => {
        if (!audioEl.getAttribute("src")) return;
        const failed = song;
        say("This song could not be played.");
        setTimeout(() => { if (song === failed) el("randomTrackBtn").click(); }, 3000);
    });

    // ---- The line to the server ----

    let room = null; // { code, key }
    let after = 0;

    async function ask(body) {
        const response = await fetch("./api/room", {
            method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
        return data;
    }

    async function open() {
        let old = {};
        try { old = JSON.parse(localStorage.getItem(STORAGE)) || {}; } catch (_) { /* a new code then */ }
        const answer = await ask({ action: "open", ...(room || old) });
        room = { code: answer.code, key: answer.key };
        after = answer.after;
        try { localStorage.setItem(STORAGE, JSON.stringify(room)); } catch (_) { /* a new code after a reload */ }
        el("tvCode").textContent = room.code;
        await drawCode(`${location.origin}/remote#${room.code}`);
        phones = 0;
        showPair();
        tell();
    }

    let library = null;
    async function drawCode(text) {
        library = library || new Promise((done, failed) => {
            const script = document.createElement("script");
            Object.assign(script, { src: "./qrcode.js", onload: done, onerror: failed });
            document.head.append(script);
        });
        await library.then(() => {
            const code = qrcode(0, "M");
            code.addData(text);
            code.make();
            el("tvQr").innerHTML = code.createSvgTag({ scalable: true, margin: 3 });
        }).catch(() => { library = null; }); // the letters still work
    }

    async function listen() {
        for (;;) {
            try {
                if (!room) await open();
                const answer = await ask({ action: "wait", ...room, after, phones });
                phones = answer.phones;
                showPair();
                for (const command of answer.commands) {
                    after = command.id;
                    try { await run(command); } catch (err) { say(err.message || "That did not work."); }
                }
            } catch (err) {
                if (err.status === 404) await open().catch(() => sleepFor(5000)); // the server was restarted
                else await sleepFor(err.status === 429 ? 60000 : 3000);
            }
        }
    }

    // ---- Commands from the phone ----

    const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
    const text = (value) => String(value || "").slice(0, 200);

    /** A phone can send anything: only take what a song needs. */
    function cleanSong(data) {
        const audio = String((data && data.Audio) || "");
        if (!/^https:\/\/\S+$/.test(audio) && !/^\.\/api\/stream\?src=https%3A/.test(audio)) throw new Error("This song could not be played.");
        return {
            Artist: text(data.Artist), Title: text(data.Title) || "Unknown title", Additional: text(data.Additional) || false, Audio: audio,
            Cover: /^(https:\/\/|data:image\/|\.\/cover\/)/.test(data.Cover) ? data.Cover : "./cover/mcat.png",
            Genre: data.Genre in settings.genreColors ? data.Genre : "Default",
            Color: parseHex(data.Color) || undefined,
            CoverLink: /^https:\/\//.test(data.CoverLink) ? data.CoverLink : undefined,
            Markers: genreMarkers.cleanMarkers(data.Markers),
            Mix: typeof data.Mix === "boolean" ? data.Mix : undefined,
            Songs: mixSongs.cleanSongs(data.Songs)
        };
    }

    const actions = {
        toggle: () => el("playPauseBtn").click(),
        next: () => el("randomTrackBtn").click(),
        volume(value) {
            el("outputVolumeSlider").value = Math.max(0, Math.min(1, number(value)));
            el("outputVolumeSlider").dispatchEvent(new Event("input"));
        },
        seek(value) {
            if (window.liveSource) return liveSource.seek(number(value));
            if (audioEl.duration > 0) audioEl.currentTime = Math.max(0, Math.min(audioEl.duration - 0.5, number(value)));
        },
        genre(value) {
            if (!(value in settings.genreColors)) return;
            el("genreSelect").value = value;
            el("genreSelect").dispatchEvent(new Event("change"));
        },
        background(value) {
            if ((value === "soda") !== (background === "soda")) el("backgroundBtn").click();
        },
        play(value) {
            const found = songList.find((item) => item.Audio && item.Audio === value);
            if (!found) throw new Error("This song is no longer in the list.");
            window.playSong(found);
        },
        music: (value) => musicPlayer.use(value),
        song: (value) => window.guestSongs.play(cleanSong(value)),
        link: (value) => window.guestSongs.playLink(String(value))
    };
    async function run(command) {
        if (command.type === "link" || command.type === "music") {
            // Reading a file or connecting can take a while; the other buttons keep working
            actions[command.type](command.value).catch((err) => say(err.message));
        } else {
            actions[command.type](command.value);
        }
        tell();
    }

    // ---- What the TV is doing ----

    let telling = false;
    let again = false;
    let tellTimer = null;

    function tell() {
        clearTimeout(tellTimer);
        tellTimer = setTimeout(sendState, 120);
    }
    async function sendState() {
        if (!room) return;
        if (telling) { again = true; return; }
        telling = true;
        const now = currentGenre() || {};
        const track = song && !window.liveSource && !tabShare.active && screenSong();
        const { Artist = "", Title = "", Additional = "", Genre = "Default", Color = "", Cover = "", Audio = "", CoverLink = "" } = song || {};
        try {
            await ask({ action: "state", ...room, state: {
                // Covers from inside a file are too large to send around
                song: { Artist, Title, Additional: Additional || "", Genre, Color, Audio, CoverLink, Cover: Cover && Cover.length < 2000 ? Cover : "" },
                now: { Genre: now.Genre, Color: now.Color }, // after a genre switch in the song
                ...(track && track !== song ? { track: { ...track, Cover: track.Cover && track.Cover.length < 2000 ? track.Cover : "" } } : {}), // the song in a mix
                started, music: musicPlayer.on, musicSupported: musicPlayer.supported,
                ...(window.liveSource ? { playing: liveSource.playing, time: liveSource.time, duration: liveSource.duration }
                    : { playing: !audioEl.paused, time: audioEl.currentTime || 0, duration: audioEl.duration || 0 }),
                volume: Number(el("outputVolumeSlider").value), background, message
            } });
        } catch (_) { /* listen() connects again when needed */ }
        telling = false;
        if (again) { again = false; tell(); }
    }
    for (const name of ["playing", "pause", "seeked", "loadedmetadata", "ended"]) audioEl.addEventListener(name, tell);
    document.addEventListener("songcolour", tell);
    document.addEventListener("mixsong", tell);
    document.addEventListener("livesource", tell);
    document.addEventListener("livevolume", tell);
    document.addEventListener("tracklist", tell);
    el("outputVolumeSlider").addEventListener("input", tell);
    setInterval(tell, 10000);

    listen();
})();
