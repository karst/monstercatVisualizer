// The phone as a remote for a TV that shows /tv. See rooms.js for how they talk.
(() => {
    "use strict";
    const CODE = "tvCode";
    const el = (id) => document.getElementById(id);
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const PLAY = "M7 4.5v15L20 12z";
    const PAUSE = "M6.5 5h4v14h-4zM13.5 5h4v14h-4z";
    const genreColors = withNewGenres((typeof settings !== "undefined" && settings.genreColors) || { Default: "#FFFFFF" });
    const songs = (typeof songList !== "undefined" ? songList : []).filter((item) => item && !item.Info && item.Title && item.Audio);

    let code = "";
    let state = null;
    let version = -1;
    let online = null;
    let received = 0; // when the state came in, to let the time run on
    let session = 0;
    let request = null;
    let connected = false;
    const busy = { seek: 0, volume: 0, genre: 0 }; // until when your finger wins from the TV
    const hold = (name, ms = 1500) => { busy[name] = Date.now() + ms; };
    const isBusy = (name) => busy[name] > Date.now();

    const read = (key) => { try { return localStorage.getItem(key); } catch (_) { return null; } };
    const write = (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch (_) { /* only for this visit */ } };

    async function ask(path, body, signal) {
        const response = await fetch(path, {
            method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: response.status });
        return data;
    }

    // ---- Connection ----

    el("tvAddress").textContent = `${location.host}/tv`;

    function showConnect(text = "", isError = false) {
        connected = false;
        session++;
        request?.abort();
        el("connect").hidden = false;
        el("remote").hidden = true;
        el("connectBtn").disabled = false;
        el("connectStatus").textContent = text;
        el("connectStatus").classList.toggle("error", isError);
    }

    async function connect(value) {
        code = value.toUpperCase().replace(/[^A-Z]/g, "");
        el("code").value = code;
        if (code.length !== 5) return showConnect("The code has five letters.", true);
        version = -1;
        online = null;
        el("connectBtn").disabled = true;
        el("connectStatus").textContent = "Connecting...";
        watch();
    }

    async function watch() {
        const mine = ++session;
        request?.abort();
        while (mine === session) {
            request = new AbortController();
            try {
                const answer = await ask("./api/room", { action: "watch", code, id, after: version, online }, request.signal);
                if (mine !== session) return;
                if (!connected) {
                    connected = true;
                    write(CODE, code);
                    history.replaceState(null, "", `#${code}`);
                    el("connect").hidden = true;
                    el("remote").hidden = false;
                    window.scrollTo(0, 0);
                }
                const changed = answer.version !== version;
                ({ version, online } = answer);
                if (changed) {
                    state = answer.state;
                    received = Date.now();
                }
                show();
            } catch (err) {
                if (mine !== session) return;
                if (err.status === 429 || (err.status && !connected)) return showConnect(err.message, true);
                // The TV or the server is away for a moment: keep trying
                online = false;
                show();
                await sleep(3000);
            }
        }
    }

    async function send(type, value) {
        try {
            await ask("./api/room", { action: "send", code, id, command: { type, value } });
        } catch (err) {
            el("status").textContent = err.message;
            el("status").classList.add("error");
        }
    }
    // Sliders send at most eight times per second, and always their last position
    function slow(type) {
        let timer = null;
        let next;
        return (value) => {
            next = value;
            timer = timer || setTimeout(() => { timer = null; send(type, next); }, 120);
        };
    }

    el("codeForm").addEventListener("submit", (event) => { event.preventDefault(); connect(el("code").value); });
    el("leave").addEventListener("click", () => {
        write(CODE, null);
        history.replaceState(null, "", location.pathname);
        el("code").value = "";
        showConnect();
    });
    window.addEventListener("hashchange", () => { if (location.hash.length > 1) connect(location.hash.slice(1)); });
    document.addEventListener("visibilitychange", () => {
        if (!connected) return;
        if (document.visibilityState === "visible") watch();
        else { session++; request?.abort(); } // a phone in your pocket does not have to listen
    });

    // ---- Now playing ----

    const colourOf = (item) => parseHex(item.Color) || genreColors[item.Genre] || "#FFFFFF";
    const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

    function show() {
        const status = !online ? "The TV is not answering. Is the visualizer still open?"
            : !state ? "Connected" : state.message ? state.message.text
                : !state.started ? "Press OK on your TV to start the music" : `Connected to TV ${code}`;
        el("status").textContent = status;
        el("status").classList.toggle("error", !online || Boolean(state && state.message));
        if (!state) return;

        const song = state.song;
        const colour = colourOf(state.now || song);
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
        document.documentElement.style.setProperty("--colour", colour);
        document.documentElement.style.setProperty("--on-colour", r * 0.299 + g * 0.587 + b * 0.114 > 140 ? "#111" : "#fff");
        const names = state.track || song; // the song in a mix
        el("artist").textContent = names.Artist || "Unknown artist";
        el("title").textContent = names.Title + (names.Additional ? ` (${names.Additional})` : "");
        const own = myLinks().find((item) => item.Audio === song.Audio);
        const cover = coverSource(names.Cover || song.Cover || (own && own.Cover));
        if (el("cover").getAttribute("src") !== cover) el("cover").src = cover;
        el("cover").style.background = logoColor([r, g, b]); // only seen behind the logo
        el("coverCredit").hidden = !names.CoverLink;
        if (/^https:\/\//.test(names.CoverLink)) el("coverCredit").href = names.CoverLink;
        el("toggleIcon").setAttribute("d", state.playing ? PAUSE : PLAY);
        el("toggle").setAttribute("aria-label", state.playing ? "Pause" : "Play");
        if (!isBusy("volume")) el("volume").value = state.volume;
        for (const button of document.querySelectorAll("[data-background]")) {
            button.setAttribute("aria-pressed", String(button.dataset.background === state.background));
        }
        rememberLink(song);
        showGenre(song);
        showMusic();
        showTime();
        markPlaying();
    }

    function showTime() {
        if (!state) return;
        const duration = state.duration || 0;
        const running = state.playing && online ? (Date.now() - received) / 1000 : 0;
        if (!isBusy("seek")) {
            el("seek").max = duration || 1;
            el("seek").value = Math.min(duration, state.time + running);
        }
        el("time").textContent = clock(Number(el("seek").value));
        el("duration").textContent = clock(duration);
    }
    setInterval(() => { if (connected) showTime(); }, 500);

    el("cover").addEventListener("error", () => {
        if (!isLogo(el("cover"))) el("cover").src = coverSource("");
    });
    el("toggle").addEventListener("click", () => {
        if (state) { // shows the new button right away
            state.time = Number(el("seek").value);
            received = Date.now();
            state.playing = !state.playing;
            show();
        }
        send("toggle");
    });
    el("next").addEventListener("click", () => send("next"));
    el("restart").addEventListener("click", () => send("seek", 0));
    const sendVolume = slow("volume");
    el("volume").addEventListener("input", () => { hold("volume"); sendVolume(Number(el("volume").value)); });
    el("seek").addEventListener("input", () => { hold("seek", 60000); showTime(); });
    el("seek").addEventListener("change", () => {
        if (state) { state.time = Number(el("seek").value); received = Date.now(); }
        hold("seek", 0);
        send("seek", Number(el("seek").value));
    });
    for (const button of document.querySelectorAll("[data-background]")) {
        button.addEventListener("click", () => send("background", button.dataset.background));
    }

    // ---- Genre: a preview on the TV, and a vote when you ask for it ----

    let voteFor = ""; // the song the information below belongs to
    let info = null;
    let chosen = "";

    function showGenre(song) {
        const names = Object.keys(genreColors);
        if (voteFor !== song.Audio + song.Title) {
            voteFor = song.Audio + song.Title;
            info = null;
            chosen = "";
            sayVote("");
            loadVotes(song);
        }
        if (!isBusy("genre")) {
            const options = names.map((name) => new Option(name === "Default" ? "Not set" : name, name));
            if (song.Color) options.unshift(new Option("Custom colour", ""));
            // Rebuilding an open list would close it
            if (el("genre").options.length !== options.length) el("genre").replaceChildren(...options);
            el("genre").value = song.Color ? "" : names.includes(song.Genre) ? song.Genre : "Default";
        }
        const allowed = info && (admin.active || !info.locked);
        el("vote").hidden = !allowed || !chosen || chosen === info.mine || !song.Artist;
        el("vote").textContent = admin.active ? "Set for everyone" : "Place vote";
    }
    function sayVote(text) {
        el("voteStatus").textContent = text;
        el("voteStatus").hidden = !text;
    }
    async function loadVotes(song) {
        const mine = voteFor;
        const query = new URLSearchParams({ artist: song.Artist, title: song.Title, additional: song.Additional });
        const data = await fetch(`./api/genre?${query}`, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
        if (mine !== voteFor) return;
        info = data;
        if (state) showGenre(state.song);
    }
    el("genre").addEventListener("change", () => {
        chosen = el("genre").value;
        if (!chosen || !state) return;
        hold("genre");
        state.song.Genre = chosen;
        state.song.Color = "";
        delete state.now; // until the TV tells it
        sayVote("");
        send("genre", chosen);
        show();
    });
    el("vote").addEventListener("click", async () => {
        const song = state.song;
        const genre = chosen;
        el("vote").disabled = true;
        try {
            info = await ask("./api/genre", { artist: song.Artist, title: song.Title, additional: song.Additional, genre });
            sayVote(info.changed ? "Changed for everyone."
                : info.leading && info.leading.genre === genre ? `Thanks! ${genre} has ${info.leading.votes} of ${info.needed} votes.` : "Thanks for your vote!");
            chosen = "";
        } catch (err) {
            sayVote(err.message);
        }
        el("vote").disabled = false;
        showGenre(state.song);
    });
    document.addEventListener("admin", () => { if (state) showGenre(state.song); showMusic(); });

    // ---- Music Assistant: your own, the TV connects to it ----

    const MUSIC = "musicAddress"; // the same as in the visualizer on this phone
    let relayAddress = ""; // what the admin filled in for the connection through the server
    document.addEventListener("admin", async () => {
        if (!admin.active) return showMusic();
        relayAddress = (await fetch("./api/music", { cache: "no-store" }).then((res) => res.json()).catch(() => ({}))).address || "";
        showMusic();
    });
    function showMusic() {
        const playing = Boolean(state && state.music);
        // Many TV browsers cannot reach a device at home. For the admin they go through the server.
        el("music").hidden = !state || !(playing || state.musicSupported || admin.active);
        el("music").textContent = playing ? "Stop Music Assistant" : "Play from Music Assistant";
        if (playing || el("music").hidden) el("musicForm").hidden = true;
    }
    async function playMusic(address) {
        el("status").textContent = "The TV is connecting to Music Assistant. It may ask for permission: choose Allow there.";
        el("status").classList.remove("error");
        window.scrollTo({ top: 0, behavior: "smooth" });
        // Lets the server know the address too, for a TV that cannot connect by itself
        if (admin.active) await ask("./api/music", { address }).catch(() => {});
        send("music", { address });
    }
    el("music").addEventListener("click", () => {
        if (state && state.music) {
            el("status").textContent = "Stopping...";
            return send("music", null);
        }
        if (!el("musicForm").hidden) { el("musicForm").hidden = true; return; }
        el("musicAddress").value = read(MUSIC) || relayAddress;
        el("musicForm").hidden = false;
        if (!el("musicAddress").value) el("musicAddress").focus();
    });
    el("musicForm").addEventListener("submit", (event) => {
        event.preventDefault();
        try {
            const address = musicAddress.labelOf(musicAddress.readAddress(el("musicAddress").value));
            write(MUSIC, address);
            el("musicForm").hidden = true;
            playMusic(address);
        } catch (err) {
            el("musicHelp").textContent = err.message;
        }
    });

    admin.refresh();

    // ---- Songs ----

    // The same list as "My links" in the visualizer, when it was used on this phone
    function myLinks() {
        try {
            const saved = JSON.parse(read("myLinks"));
            return Array.isArray(saved) ? saved.filter((item) => item && item.Audio && item.Title) : [];
        } catch (_) {
            return [];
        }
    }

    const isRelayed = (src) => /^https:\/\/((drive|docs)\.google|(www\.)?dropbox)\.com\//.test(src);
    let pasted = ""; // the link you sent: it joins My links once the TV has read it

    el("linkForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const src = el("link").value.trim();
        if (!/^https:\/\/\S+$/.test(src)) return;
        pasted = isRelayed(src) ? `./api/stream?src=${encodeURIComponent(src)}` : src;
        send("link", src);
        el("link").value = "";
        el("link").blur();
        el("status").textContent = "The TV is reading the song...";
        el("status").classList.remove("error");
    });

    function rememberLink(song) {
        if (!pasted || song.Audio !== pasted) return;
        const links = myLinks();
        const old = links.find((item) => item.Audio === song.Audio);
        const entry = { ...old, ...song, Additional: song.Additional || false, Cover: song.Cover || (old && old.Cover) || "./cover/mcat.png", Color: song.Color || undefined, CoverLink: song.CoverLink || undefined };
        if (old && JSON.stringify(old) === JSON.stringify(entry)) return;
        write("myLinks", JSON.stringify([entry, ...links.filter((item) => item !== old)].slice(0, 50)));
        showList();
    }

    function showList() {
        const words = el("search").value.toLowerCase().split(/\s+/).filter(Boolean);
        const matches = (item) => { const label = trackLabel(item).toLowerCase(); return words.every((word) => label.includes(word)); };
        const row = (item, choose) => {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.audio = item.Audio;
            const colour = document.createElement("i");
            colour.style.background = colourOf(item);
            const text = document.createElement("span");
            const name = document.createElement("span");
            name.className = "name";
            name.textContent = item.Title + (item.Additional ? ` (${item.Additional})` : "");
            const artist = document.createElement("small");
            artist.textContent = item.Artist || "";
            text.append(name, artist);
            button.append(colour, text);
            button.addEventListener("click", choose);
            const line = document.createElement("li");
            line.append(button);
            return line;
        };
        const heading = (text) => Object.assign(document.createElement("li"), { className: "group", textContent: text });
        const own = myLinks().filter(matches);
        const shared = songs.filter(matches);
        const lines = [];
        if (own.length) lines.push(heading("My links on this phone"), ...own.map((item) => row(item, () => send("song", item))), heading("Everyone's songs"));
        lines.push(...shared.map((item) => row(item, () => send("play", item.Audio))));
        if (!own.length && !shared.length) lines.push(heading("No songs found"));
        el("list").replaceChildren(...lines);
        markPlaying();
    }
    function markPlaying() {
        for (const button of el("list").querySelectorAll("button")) {
            button.setAttribute("aria-current", String(Boolean(state) && button.dataset.audio === state.song.Audio));
        }
    }
    el("search").addEventListener("input", showList);
    showList();

    // The code from the QR code, or the TV you used last time
    const first = location.hash.slice(1) || read(CODE);
    if (first) connect(first);
})();
