// "Songs" in the menu, only for mixes: which song starts where (mix-songs.js). Saving goes together with the genre
// switches (marker-editor.js). Visitors who cannot change a mix can see its songs and jump to them.
(() => {
    "use strict";
    const { isMix, songsOf, songAt, readName, nameOf, parseTracklist } = window.mixSongs;
    const { clock, readClock, input, smallButton, editable } = window.markerTools;
    const edits = window.songEdits;
    const el = (id) => document.getElementById(id);
    const panel = el("mixPanel");
    let shownAs = "";
    let busy = false; // the change comes from the list itself
    let rows = [];
    let searches = 0;

    const songsIn = () => song.Songs || [];
    const contentOf = () => JSON.stringify([song.Audio, edits.canEdit(), song.Genre, song.Color, songsIn()]);
    const say = (text, isError) => edits.say("mixStatus", text, isError);

    function setSongs(list) {
        busy = true;
        edits.setSongs(list);
        busy = false;
        shownAs = contentOf();
        label();
    }
    const update = (time, changes) => setSongs(songsIn().map((item) => (item.Time === time ? { ...item, ...changes } : item)));

    function play(time) {
        audioEl.currentTime = time;
        if (audioEl.paused) el("playPauseBtn").click();
    }

    // ---- Genres and covers ----

    const missing = () => songsIn().filter((item) => !item.Cover || (item.Time > 0 && !item.Genre && !item.Color));

    async function search(list) {
        const id = ++searches;
        const audio = song.Audio;
        const goOn = () => id === searches && song.Audio === audio && edits.canEdit();
        let genres = 0;
        const complete = await window.mixLookup.lookupSongs(list, {
            known: Object.keys(settings.genreColors), goOn,
            progress: (done, total) => { if (goOn()) say(`Looking for genres and covers: ${done + 1} of ${total}...`); },
            found(wanted, result) {
                const item = songsIn().find((other) => other.Time === wanted.Time && nameOf(other) === nameOf(wanted));
                if (!item) return; // changed or removed meanwhile
                const changes = {};
                if (!item.Cover && result.Cover) Object.assign(changes, { Cover: result.Cover, CoverLink: result.CoverLink });
                if (result.Genre) {
                    if (item.Time === 0) {
                        if ((song.Genre || "Default") === "Default" && !song.Color) { genres++; busy = true; edits.setStart(result.Genre); busy = false; }
                    } else if (!item.Genre && !item.Color) { genres++; changes.Genre = result.Genre; }
                }
                if (Object.keys(changes).length) update(item.Time, changes);
                refreshRow(item.Time);
            }
        });
        if (!complete || !goOn()) return;
        const left = missing().filter((item) => item.Time > 0 && !item.Genre && !item.Color).length;
        edits.changed(`${genres ? `Found ${genres} ${genres === 1 ? "genre" : "genres"}.` : "Search done."}${left ? ` ${left} ${left === 1 ? "song has" : "songs have"} no genre yet.` : ""}`);
        el("mixFindBtn").hidden = !missing().length;
    }

    // ---- The list ----

    function row(item) {
        const line = document.createElement("div");
        line.className = "mix-row";
        const isStart = item.Time === 0;
        const look = () => (isStart ? song : item);
        const paint = () => line.style.setProperty("--colour", look().Genre || look().Color ? colorOf(look()) : "#777");
        paint();
        const listen = smallButton("▶", `Play ${nameOf(item)}`, () => play(item.Time));
        if (!edits.canEdit()) {
            const time = Object.assign(document.createElement("span"), { textContent: clock(item.Time).replace(/\.\d+$/, "") });
            const name = Object.assign(document.createElement("span"), { className: "mix-name", textContent: trackLabel(item), title: trackLabel(item) });
            line.classList.add("reading");
            line.append(listen, time, name);
            return { line, item };
        }

        const time = input(clock(item.Time), `Start of ${nameOf(item)}`);
        editable(time, {
            read: readClock, show: clock, min: 0, max: audioEl.duration || Infinity, wrong: "Use a time within the mix, like 4:12", say,
            use(value) {
                if (songsIn().some((other) => other.Time === value)) return "There already is a song at this moment.";
                // The song at 0:00 has the genre of the mix itself, so it has to keep that when it moves
                const genre = isStart ? { Genre: song.Genre === "Default" ? undefined : song.Genre, Color: song.Color } : {};
                update(item.Time, { ...genre, Time: value });
                build();
                rows.find((other) => other.item.Time === value)?.line.querySelector("input").focus();
            }
        });

        const name = input(nameOf(item), `Artist and title at ${clock(item.Time)}`);
        name.inputMode = "text";
        name.maxLength = 400;
        name.placeholder = "Artist - Title";
        name.addEventListener("keydown", (event) => { if (event.key === "Enter") name.blur(); });
        name.addEventListener("change", () => {
            const names = readName(name.value);
            if (!names.Title) { name.value = nameOf(item); return say("A song needs a title. Use ✕ to remove it.", true); }
            // Another song has another cover; the genre stays when there is one
            update(item.Time, { Additional: undefined, ...names, Cover: undefined, CoverLink: undefined });
            item = songsIn().find((other) => other.Time === item.Time);
            name.value = nameOf(item);
            search([item]);
        });

        const cell = document.createElement("div");
        cell.className = "mix-genre";
        const select = document.createElement("select");
        select.setAttribute("aria-label", `Genre of ${nameOf(item)}`);
        cell.append(select);
        const picker = createGenrePicker(select, () => {
            if (!picker.valid) return;
            const chosen = { Genre: picker.genre || undefined, Color: picker.colour || undefined };
            if (isStart) { busy = true; edits.setStart(chosen.Genre || "Default", chosen.Color); busy = false; shownAs = contentOf(); }
            else { item = { ...item, ...chosen }; update(item.Time, chosen); }
            paint();
        });
        picker.fill(settings.genreColors);
        if (!isStart) select.prepend(new Option("No switch", ""));
        const showGenre = () => {
            picker.set(look().Genre, look().Color);
            if (!isStart && !look().Genre && !look().Color) select.value = "";
        };
        showGenre();

        const remove = smallButton("✕", `Remove ${nameOf(item)}`, () => {
            setSongs(songsIn().filter((other) => other.Time !== item.Time));
            build();
        });
        line.append(listen, time, name, cell, remove);
        return { line, get item() { return item; }, refresh(fresh) { item = fresh; showGenre(); paint(); } };
    }

    /** Shows what was found, without disturbing the rest of the list. */
    function refreshRow(time) {
        const fresh = songsIn().find((item) => item.Time === time);
        const shown = rows.find((other) => other.item.Time === time);
        if (fresh && shown && shown.refresh && !panel.hidden) shown.refresh(fresh);
    }

    function build() {
        shownAs = contentOf();
        rows = songsIn().map(row);
        el("mixList").replaceChildren(...rows.map((item) => item.line));
        el("mixActions").hidden = el("mixStatus").hidden = !edits.canEdit();
        if (!edits.canEdit()) el("mixPasteRow").hidden = true;
        else if (!rows.length) el("mixPasteRow").hidden = false;
        el("mixFindBtn").hidden = !edits.canEdit() || !missing().length;
        markNow();
    }

    let marked = -1;
    function markNow(follow) {
        const index = songAt(songsIn(), heardTime() + 0.3);
        rows.forEach(({ line }, i) => line.classList.toggle("now", i === index));
        if (follow && index !== marked && rows[index] && !panel.contains(document.activeElement)) {
            const list = el("mixList");
            const { line } = rows[index];
            if (line.offsetTop < list.scrollTop || line.offsetTop + line.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = line.offsetTop - 40;
        }
        marked = index;
    }

    function label() {
        const count = songsIn().length;
        el("mixBtnLabel").textContent = count ? `Songs (${count})` : "Songs";
    }

    function show() {
        if (!song || !song.Audio || busy) return;
        const live = tabShare.active || Boolean(window.liveSource);
        const visible = !live && isMix(song, audioEl.duration) && (edits.canEdit() || songsOf(song).length > 0);
        el("mixBtn").hidden = !visible;
        label();
        if (!visible) return close();
        if (panel.hidden) return;
        if (shownAs !== contentOf()) {
            const same = shownAs && JSON.parse(shownAs)[0] === song.Audio;
            build();
            if (!same) edits.status("mixStatus");
        }
        el("mixSaveBtn").hidden = !edits.canSave();
        markNow();
    }
    function close() {
        panel.hidden = true;
        shownAs = "";
        el("mixBtn").setAttribute("aria-expanded", "false");
    }

    el("mixBtn").addEventListener("click", () => {
        if (!panel.hidden) {
            close();
            return el("mixBtn").blur(); // lets the menu fade out again
        }
        panel.hidden = false;
        el("mixBtn").setAttribute("aria-expanded", "true");
        show();
    });

    el("mixAddBtn").addEventListener("click", () => {
        const time = Math.round(heardTime() * 100) / 100;
        if (songsIn().some((item) => item.Time === time)) return say("There already is a song at this moment.", true);
        setSongs([...songsIn(), { Time: time, Artist: "", Title: "New song" }]);
        build();
        const field = rows.find(({ item }) => item.Time === time).line.querySelector('input[inputmode="text"]');
        field.focus();
        field.select();
        say("Type the artist and title, like: Artist - Title");
    });
    el("mixPasteBtn").addEventListener("click", () => {
        el("mixPasteRow").hidden = !el("mixPasteRow").hidden;
        if (!el("mixPasteRow").hidden) el("mixText").focus();
    });
    el("mixReadBtn").addEventListener("click", () => {
        const { songs, skipped } = parseTracklist(el("mixText").value);
        const inside = songs.filter((item) => !(item.Time >= audioEl.duration));
        if (!inside.length) return say("No songs found. Every song needs a time, like: 4:12 Artist - Title", true);
        // A song that is already there at that moment keeps its genre and cover when it is the same one
        const before = new Map(songsIn().map((item) => [`${item.Time} ${nameOf(item)}`, item]));
        const added = new Set(inside.map((item) => item.Time));
        setSongs([...songsIn().filter((item) => !added.has(item.Time)), ...inside.map((item) => before.get(`${item.Time} ${nameOf(item)}`) || item)]);
        el("mixText").value = "";
        el("mixPasteRow").hidden = true;
        build();
        const left = skipped + songs.length - inside.length;
        const list = missing();
        if (left) edits.changed(`Added ${inside.length} songs. ${left} ${left === 1 ? "line was" : "lines were"} left out: no time, no name, or after the end.`);
        setTimeout(() => search(list), left ? 4000 : 0);
    });
    el("mixFindBtn").addEventListener("click", () => search(missing()));
    el("mixSaveBtn").addEventListener("click", () => edits.save());

    const addLabel = () => { el("mixAddBtn").textContent = `+ Add at ${clock(Math.floor(heardTime() * 10) / 10)}`; };
    setInterval(() => { if (!panel.hidden) { addLabel(); markNow(true); } }, 200);
    for (const name of ["songcolour", "admin", "tabshare", "livesource", "tracklist"]) document.addEventListener(name, show);
    for (const name of ["durationchange", "loadedmetadata", "loadstart"]) audioEl.addEventListener(name, show);
    show();
})();
