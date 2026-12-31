// "Genre switches" in the menu: the spots where the song that is playing goes on in another genre (genre-markers.js).
// For your own links they are kept in this browser. In the shared list only the admin can save them.
(() => {
    "use strict";
    const { MAX_FADE, DEFAULT_FADE, cleanMarkers, markerAt } = window.genreMarkers;
    const { cleanSongs, songsOf, allMarkers } = window.mixSongs;
    const LEAD = 2; // seconds of music before the switch, when you listen to it
    const el = (id) => document.getElementById(id);
    const panel = el("markerPanel");
    const drafts = new Map(); // Audio -> { Genre, Color, Markers, Songs }: changes by the admin that are not saved yet
    let shownFor = null; // the song in the panel
    let shownAs = ""; // what the list looked like when it was made
    let busy = false; // the change comes from the list itself
    let rows = [];

    const contentOf = (item) => JSON.stringify([item.Genre, item.Color, markersOf(item)]);

    const markersOf = (item) => (item && item.Markers) || [];
    const isLive = () => tabShare.active || Boolean(window.liveSource);
    const isOwn = () => window.ownLinks.has(song.Audio);
    const listed = () => songList.find((item) => item.Audio && window.songLinks.fileKey(item.Audio) === window.songLinks.fileKey(song.Audio));
    const canSave = () => admin.active && Boolean(listed());
    const canEdit = () => Boolean(song && song.Audio) && !isLive() && (isOwn() || canSave());

    /** 64.25 becomes "1:04.25", 64 becomes "1:04.0" */
    function clock(seconds) {
        const hundredths = Math.round(seconds * 100);
        const rest = hundredths % 6000;
        return `${Math.floor(hundredths / 6000)}:${rest < 1000 ? "0" : ""}${(rest / 100).toFixed(hundredths % 10 ? 2 : 1)}`;
    }
    /** "1:04.2", "64,2" and "1:01:04" all work. NaN when it is not a time. */
    function readClock(text) {
        const value = text.trim().replace(",", ".");
        if (!/^(\d+:){0,2}\d+(\.\d*)?$/.test(value)) return NaN;
        return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
    }

    // The list of songs in a mix (mix-editor.js) is saved together with the switches, so both show how that went
    const STATUS = ["markerStatus", "mixStatus"];
    function sayIn(id, text, isError = false) {
        el(id).textContent = text;
        el(id).classList.toggle("error", isError);
    }
    const say = (text, isError) => sayIn("markerStatus", text, isError);
    const sayBoth = (text, isError) => STATUS.forEach((id) => sayIn(id, text, isError));
    const partsOf = (item) => ({ Genre: item.Genre || "Default", Color: item.Color, Markers: item.Markers, Songs: item.Songs });

    // ---- Changing ----

    function changed(news = "") {
        busy = false;
        const tell = (text) => sayBoth(`${news} ${text}`.trim());
        if (canSave()) {
            if (!isOwn()) drafts.set(song.Audio, partsOf(song));
            tell(isOwn() ? "Saved for you. Press Save for everyone to change the shared song too." : "Only you see this now. Press Save for everyone to keep it.");
        } else {
            tell(window.songLinks.isSaved(song.Audio) ? "Saved in this browser." : "This stays until you close the page. Press Save to My links to keep it.");
        }
        shownAs = contentOf(song);
        drawTicks();
    }
    function setStart(genre, colour) {
        busy = true;
        if (isOwn()) window.ownLinks.setGenre(genre, colour);
        else {
            Object.assign(song, { Genre: genre, Color: colour || undefined });
            changeColor(song);
        }
        changed();
    }
    function setMarkers(list) {
        const markers = cleanMarkers(list);
        busy = true;
        if (isOwn()) window.ownLinks.setMarkers(markers);
        else {
            song.Markers = markers.length ? markers : undefined;
            changeColor(song);
        }
        changed();
    }
    function setSongs(list) {
        const songs = cleanSongs(list);
        busy = true;
        if (isOwn()) window.ownLinks.setSongs(songs);
        else {
            song.Songs = songs.length ? songs : undefined;
            changeColor(song);
        }
        changed();
    }
    const replace = (index, changes) => setMarkers(markersOf(song).map((item, i) => (i === index ? { ...item, ...changes } : item)));

    function add() {
        const time = Math.round(heardTime() * 100) / 100;
        const markers = markersOf(song);
        if (time <= 0) return say("Play or skip to the spot first. The start of the song is already in the list.", true);
        if (markers.some((item) => item.Time === time)) return say("There already is a switch at this moment.", true);
        const all = allMarkers(song);
        const { Genre, Color } = all[markerAt(all, time)] || song;
        setMarkers([...markers, { Time: time, Fade: DEFAULT_FADE, Genre: Genre || "Default", Color }]);
        build();
        say("Now choose the genre from here.");
        rows[markersOf(song).findIndex((item) => item.Time === time) + 1].querySelector("select").focus();
    }

    // ---- The list ----

    function input(value, label, disabled = false) {
        const field = document.createElement("input");
        Object.assign(field, { type: "text", value, disabled, autocomplete: "off", inputMode: "decimal" });
        field.setAttribute("aria-label", label);
        return field;
    }
    function smallButton(text, label, onClick) {
        const button = document.createElement("button");
        Object.assign(button, { type: "button", textContent: text, title: label });
        button.setAttribute("aria-label", label);
        button.addEventListener("click", onClick);
        return button;
    }
    /** Enter or leaving the field uses the value, the arrows go up and down by 0.1. */
    function editable(field, { read, show, min, max, wrong, use, say: tell = say }) {
        let before = field.value;
        const apply = () => {
            if (field.value === before) return;
            const value = read(field.value);
            const error = value >= min && value <= max ? use(Math.round(value * 100) / 100) : wrong;
            if (error) {
                field.value = before;
                return tell(error, true);
            }
            before = field.value = show(value);
        };
        field.addEventListener("change", apply);
        field.addEventListener("keydown", (event) => {
            const step = { ArrowUp: 0.1, ArrowDown: -0.1 }[event.key];
            if (event.key === "Enter") apply();
            if (!step) return;
            event.preventDefault();
            const value = read(field.value);
            if (Number.isNaN(value)) return;
            field.value = show(Math.max(min, Math.min(max, value + step)));
            apply();
        });
    }

    function row(item, index) {
        const isStart = index < 0;
        const line = document.createElement("div");
        line.className = "marker-row";
        line.style.setProperty("--colour", colorOf(item));
        const name = isStart ? "the start" : `switch ${index + 1}`;

        const listen = smallButton("▶", isStart ? "Play from the start" : "Play from just before this switch", () => {
            audioEl.currentTime = isStart ? 0 : Math.max(0, item.Time - Math.max(LEAD, item.Fade + 1));
            if (audioEl.paused) el("playPauseBtn").click();
        });

        const time = input(clock(isStart ? 0 : item.Time), `Time of ${name}`, isStart);
        const fade = input(isStart ? "0.0 s" : `${item.Fade} s`, `Fade of ${name}, in seconds`, isStart);
        if (isStart) time.title = fade.title = "A song always starts in its own colour, without a fade";
        else {
            editable(time, {
                read: readClock, show: clock, min: 0.01, max: audioEl.duration || Infinity,
                wrong: "Use a time within the song, like 1:04.2",
                use(value) {
                    if (markersOf(song).some((other, i) => i !== index && other.Time === value)) return "There already is a switch at this moment.";
                    item = { ...item, Time: value };
                    replace(index, { Time: value });
                    // Past another switch: the list gets a new order
                    if (markersOf(song)[index].Time !== value) {
                        build();
                        rows[markersOf(song).findIndex((other) => other.Time === value) + 1].querySelector("input").focus();
                    }
                }
            });
            editable(fade, {
                read: (text) => { const value = text.replace(/s\s*$/i, "").trim().replace(",", "."); return value === "" ? NaN : Number(value); },
                show: (value) => `${Math.round(value * 100) / 100} s`, min: 0, max: MAX_FADE,
                wrong: `The fade can be 0 to ${MAX_FADE} seconds.`,
                use(value) { item = { ...item, Fade: value }; replace(index, { Fade: value }); }
            });
        }

        const cell = document.createElement("div");
        cell.className = "marker-genre";
        const select = document.createElement("select");
        select.setAttribute("aria-label", `Genre from ${name}`);
        cell.append(select);
        const picker = createGenrePicker(select, () => {
            if (!picker.valid) return;
            const chosen = { Genre: picker.genre, Color: picker.colour || undefined };
            item = { ...item, ...chosen };
            line.style.setProperty("--colour", colorOf(item));
            if (isStart) setStart(chosen.Genre, chosen.Color);
            else replace(index, chosen);
        });
        picker.fill(settings.genreColors);
        picker.set(item.Genre, item.Color);

        const last = isStart ? document.createElement("span") : smallButton("✕", `Remove ${name}`, () => {
            setMarkers(markersOf(song).filter((_, i) => i !== index));
            build();
        });
        line.append(listen, time, cell, fade, last);
        return line;
    }

    function build() {
        shownFor = song.Audio;
        shownAs = contentOf(song);
        const head = document.createElement("div");
        head.className = "marker-row marker-head";
        for (const text of ["", "Time", "Genre from here", "Fade", ""]) head.append(Object.assign(document.createElement("span"), { textContent: text }));
        rows = [row(song, -1), ...markersOf(song).map(row)];
        el("markerList").replaceChildren(head, ...rows);
        markNow();
    }

    function markNow() {
        const all = allMarkers(song);
        const reached = all[markerAt(all, heardTime())];
        const own = reached ? markersOf(song).findIndex((item) => item.Time === reached.Time) + 1 : 0;
        // The switch of a song in a mix is not in this list
        rows.forEach((line, i) => line.classList.toggle("now", i === own && (own > 0 || !reached)));
    }

    function drawTicks() {
        const count = markersOf(song).length;
        el("markerBtnLabel").textContent = count ? `Switches (${count})` : "Switches";
        const duration = audioEl.duration;
        const shown = (list) => (song && !isLive() && duration > 0 ? list.filter((item) => item.Time > 0 && item.Time <= duration) : []);
        const mark = (item, tag) => {
            const tick = document.createElement(tag);
            tick.style.left = `${item.Time / duration * 100}%`;
            if (tag === "i") tick.style.setProperty("--colour", colorOf(item));
            return tick;
        };
        el("markerTicks").replaceChildren(...shown(songsOf(song)).map((item) => mark(item, "b")), ...shown(allMarkers(song)).map((item) => mark(item, "i")));
    }

    function show() {
        const editing = canEdit();
        el("markerBtn").hidden = !editing;
        if (!editing) close();
        else if (!panel.hidden) {
            if (shownFor !== song.Audio) {
                build();
                say(drafts.has(song.Audio) ? "These changes are not saved for everyone yet." : "");
            }
            else if (!busy && shownAs !== contentOf(song)) build(); // changed somewhere else, like the genre in the menu
            markNow();
            el("markerSaveBtn").hidden = !canSave();
        }
        drawTicks();
    }
    function close() {
        panel.hidden = true;
        shownFor = null;
        el("markerBtn").setAttribute("aria-expanded", "false");
    }

    el("markerBtn").addEventListener("click", () => {
        if (!panel.hidden) {
            close();
            return el("markerBtn").blur(); // lets the menu fade out again
        }
        panel.hidden = false;
        el("markerBtn").setAttribute("aria-expanded", "true");
        show();
    });
    el("markerAddBtn").addEventListener("click", add);
    async function save() {
        const item = song;
        const buttons = [el("markerSaveBtn"), el("mixSaveBtn")];
        for (const button of buttons) button.disabled = true;
        const sent = partsOf(item);
        try {
            const response = await fetch("./api/markers", {
                method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ audio: item.Audio, genre: sent.Genre, color: sent.Color || "", markers: sent.Markers || [], songs: sent.Songs || [] })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || "This could not be saved.");
            for (const other of songList) if (other.Audio && window.songLinks.fileKey(other.Audio) === window.songLinks.fileKey(item.Audio)) Object.assign(other, sent);
            const draft = drafts.get(item.Audio);
            // Something may have changed again while this was being saved
            if (draft && Object.keys(sent).every((name) => draft[name] === sent[name])) drafts.delete(item.Audio);
            if (song.Audio === item.Audio) sayBoth(drafts.has(item.Audio) ? "Saved, but not your last change. Press Save for everyone again." : "Saved for everyone.");
        } catch (err) {
            admin.refresh(); // hides the button when the login has ended
            if (song.Audio === item.Audio) sayBoth(err.message, true);
        } finally {
            for (const button of buttons) button.disabled = false;
        }
    }
    el("markerSaveBtn").addEventListener("click", save);

    // For mix-editor.js
    window.markerTools = { showAddTime, clock, readClock, input, smallButton, editable };
    window.songEdits = {
        canEdit, canSave, setSongs, setStart, changed, save, say: sayIn,
        status: (id) => sayIn(id, drafts.has(song.Audio) ? "These changes are not saved for everyone yet." : "")
    };

    // The shared list has changed. This runs before genre-vote.js, so that it sees the changes that are not saved yet.
    document.addEventListener("tracklist", () => {
        for (const item of songList) if (drafts.has(item.Audio)) Object.assign(item, drafts.get(item.Audio));
        if (!song || !song.Audio || isOwn()) return;
        const fresh = songList.find((item) => item.Audio === song.Audio);
        const parts = (item) => JSON.stringify([cleanMarkers(item.Markers), cleanSongs(item.Songs), item.Mix]);
        if (!fresh || parts(fresh) === parts(song)) return;
        Object.assign(song, { Markers: fresh.Markers, Songs: fresh.Songs, Mix: fresh.Mix });
        changeColor(song);
    });

    /** "+ Add at 1:04.2" while the time runs. As wide as the longest time in this song, so that the buttons next to it stay put. */
    function showAddTime(button) {
        const longest = `+ Add at ${clock(Math.floor(audioEl.duration || 0))}`.length;
        button.style.minWidth = `calc(${longest}ch + 16px)`;
        button.textContent = `+ Add at ${clock(Math.floor(heardTime() * 10) / 10)}`;
    }
    const addLabel = () => showAddTime(el("markerAddBtn"));
    setInterval(() => { if (!panel.hidden) addLabel(); }, 100);
    for (const name of ["songcolour", "admin", "tabshare", "livesource"]) document.addEventListener(name, show);
    for (const name of ["durationchange", "loadedmetadata"]) audioEl.addEventListener(name, drawTicks);
    show();
})();
