// "Play from link": songs from Google Drive, Dropbox or a direct link.
// Links you play are remembered in this browser only. An admin can add a link for everyone.
(() => {
    "use strict";
    const STORAGE = "myLinks";
    const MAX_LINKS = 50;
    const NO_COVER = "./cover/mcat.png";
    const el = (id) => document.getElementById(id);
    const panel = el("linkPanel");
    const select = el("trackSelect");
    const fields = { artist: el("linkArtist"), title: el("linkTitle"), additional: el("linkAdditional") };
    const picker = createGenrePicker(el("linkGenre"), genreChanged);
    let genreChosen = false; // chosen by the visitor, so the search leaves it alone

    let current = null; // { src, audio, cover, coverLink, coverFixed } of the loaded link
    let openedBy = ""; // the button that opened the panel: "link", "edit", or "" when it is closed
    let touched = false; // something in the panel was changed and not saved yet
    let lookups = 0;
    let lookupTimer = null;
    let coverTimer = null;
    let removeTimer = null;
    let searching = Promise.resolve(); // the search that is running now

    // Sites the server passes through; anything else is played straight from its own site
    const isRelayed = (src) => /^https:\/\/((drive|docs)\.google|(www\.)?dropbox)\.com\//.test(src);

    // ---- My links ----

    function loadLinks() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE));
            return Array.isArray(saved) ? saved.filter((item) => item && item.Audio && item.Title) : [];
        } catch (_) {
            return [];
        }
    }
    let links = loadLinks();

    function remember(entry) {
        links = [entry, ...links.filter((item) => fileKey(item.Audio) !== fileKey(entry.Audio))].slice(0, MAX_LINKS);
        saveLinks();
        showLinks();
    }

    const savedLink = (audio) => links.find((item) => fileKey(item.Audio) === fileKey(audio));
    const isTab = () => tabShare.isTab(current.audio);
    // Songs whose details are yours to change: My links and a shared tab
    const isMine = (audio) => Boolean(savedLink(audio)) || tabShare.isTab(audio) || guests.has(audio);
    const guests = new Set(); // songs from a phone in TV mode: not remembered here
    const isPlaying = (audio) => Boolean(song) && fileKey(song.Audio) === fileKey(audio);

    function saveLinks() {
        try {
            localStorage.setItem(STORAGE, JSON.stringify(links));
        } catch (_) { /* storage is full or blocked: the song still plays */ }
    }

    function showLinks() {
        const old = select.querySelector("optgroup");
        if (old) old.remove();
        showEditButton();
        if (!links.length) return;
        const group = document.createElement("optgroup");
        group.label = "My links (only in this browser)";
        links.forEach((item, i) => {
            const option = document.createElement("option");
            option.value = `link:${i}`;
            option.textContent = trackLabel(item);
            group.appendChild(option);
        });
        select.appendChild(group);
        const playing = song ? links.findIndex((item) => item.Audio === song.Audio) : -1;
        if (playing >= 0) select.value = `link:${playing}`;
    }
    document.addEventListener("tracklist", showLinks);

    // "Edit" next to the track list is there while one of your own links is playing, and always while it can close its drawer
    function showEditButton() {
        el("editLinkBtn").hidden = openedBy !== "edit" && (!song || !(savedLink(song.Audio) || (tabShare.active && tabShare.isTab(song.Audio))));
    }
    document.addEventListener("tabshare", () => {
        showEditButton();
        if (!tabShare.active && current && isTab()) {
            closeDetails();
            setTabMode(false);
            status("Sharing has stopped.");
        }
    });
    audioEl.addEventListener("loadstart", () => {
        // Another song: the drawer of the previous one closes, unless you were still typing in it
        if (openedBy === "edit" && !(current && (touched || isPlaying(current.audio)))) setOpen("");
        showEditButton();
    });

    select.addEventListener("change", () => {
        const match = /^link:(\d+)$/.exec(select.value);
        const entry = match && links[match[1]];
        if (!entry) return;
        window.playSong(entry);
        findMissing(entry);
    });

    /** Applies a cover (and genre) that was found after the song had already started. */
    function updatePlaying(entry, changes) {
        const updated = { ...entry, ...changes };
        if (links.some((item) => item.Audio === entry.Audio)) {
            links = links.map((item) => (item.Audio === entry.Audio ? updated : item));
            saveLinks();
        }
        if (!song || song.Audio !== entry.Audio) return; // another song is playing by now
        song = updated;
        showCredit(updated);
        if (["Genre", "Markers", "Songs", "Mix"].some((name) => name in changes)) changeColor(updated);
        if (changes.Cover) switchCover(changes.Cover);
    }

    /** Shows changed details of the song that is playing, without starting it again. */
    function showOnScreen(entry) {
        const newCover = entry.Cover !== song.Cover;
        song = { ...song, ...entry, Audio: song.Audio }; // Color and CoverLink are undefined in entry when not used
        const item = screenSong(); // in a mix: the song that you hear
        screenNames.shown = namesKey(item);
        el("artist").innerText = item.Artist;
        const lines = titleLines(item);
        el("title").innerText = lines.title;
        el("additional").innerText = lines.additional;
        showCredit(song);
        changeColor(song);
        if (newCover) switchCover(song.Cover);
    }

    const searchWeb = (artist, title) => api(`./api/lookup?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`);

    /** When the order of artist and title is not certain: the first one that exists on the web, or else null. */
    async function settleNames(found) {
        for (const names of [found, ...(found.others || [])]) {
            const web = names.artist && names.title && await searchWeb(names.artist, names.title).catch(() => null);
            if (web && (web.cover || web.genres.length)) return names;
        }
        return null;
    }

    // For songs that were saved before a cover or a genre was found
    async function findMissing(entry) {
        if (!entry.Artist) return;
        let search = null;
        const web = () => (search = search || searchWeb(entry.Artist, entry.Title));
        const latest = () => (song && song.Audio === entry.Audio ? song : savedLink(entry.Audio) || entry);
        await Promise.allSettled([
            entry.Cover === NO_COVER && web().then((found) => {
                if (found.cover) updatePlaying(latest(), { Cover: found.cover, CoverLink: found.link || undefined });
            }),
            entry.Genre === "Default" && !entry.Color && findGenre({ artist: entry.Artist, title: entry.Title, additional: entry.Additional || "" }, knownGenres(), web).then((genre) => {
                if (genre && latest().Genre === "Default" && !latest().Color) updatePlaying(latest(), { Genre: genre });
            })
        ]);
    }

    // ---- Panel ----

    function status(text, isError = false) {
        el("linkStatus").textContent = text;
        el("linkStatus").classList.toggle("error", isError);
    }

    async function api(path, options) {
        const response = await fetch(path, options);
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Something went wrong (${response.status}).`);
        return data;
    }

    el("openLinkBtn").addEventListener("click", () => {
        if (openedBy === "link") return setOpen("");
        if (openedBy === "edit" || (current && (current.editing || isTab()))) {
            closeDetails();
            status("");
        }
        setOpen("link");
        setTabMode(false);
        el("linkUrl").focus();
    });

    el("editLinkBtn").addEventListener("click", () => {
        if (openedBy === "edit") {
            setOpen("");
            return el("editLinkBtn").blur(); // lets the menu fade out again
        }
        if (touched && current && current.editing && isPlaying(current.audio)) return setOpen("edit"); // go on where you were
        const entry = song && savedLink(song.Audio);
        if (entry) edit(entry);
        else if (tabShare.active) editTab();
    });

    // A shared tab uses the same fields as a link, without the link itself
    function setTabMode(on) {
        el("linkUrlRow").hidden = on;
        el("linkPlayBtn").textContent = on ? "Show" : "Play";
        el("extensionLink").hidden = !on || tabShare.hasExtension;
    }

    function setOpen(by) {
        openedBy = by;
        panel.hidden = !by;
        el("openLinkBtn").setAttribute("aria-expanded", String(by === "link"));
        el("editLinkBtn").setAttribute("aria-expanded", String(by === "edit"));
        if (by && !current) picker.fill(settings.genreColors);
        showEditButton();
    }
    for (const name of ["input", "change"]) panel.addEventListener(name, () => { touched = true; });

    function editTab() {
        setOpen("edit");
        setTabMode(true);
        const named = song.Title ? song : null;
        showDetails("", song.Audio, named ? { artist: song.Artist, title: song.Title } : {}, named);
        current.editing = true;
        el("linkShareBtn").hidden = true;
        fields.artist.focus();
    }

    // "Artist - Title [Label]" pasted into one of the fields, as on YouTube
    for (const field of [fields.artist, fields.title]) {
        field.addEventListener("paste", (e) => {
            if (!current || !isTab()) return;
            const text = (e.clipboardData.getData("text") || "").trim();
            const found = tidySong({ title: text, site: "www.youtube.com" });
            if (!found.artist) return;
            e.preventDefault();
            fields.artist.value = found.artist;
            fields.title.value = found.title;
            fields.additional.value = found.additional;
            lookup();
        });
    }

    function showTab() {
        const entry = details();
        if (!entry) return;
        if (entry.Artist !== song.Artist || entry.Title !== song.Title || (entry.Additional || "") !== (song.Additional || "")) {
            entry.Audio = current.audio = tabShare.newId(); // the tab plays another song now
        }
        const newCover = entry.Cover !== song.Cover;
        entry.Joined = song.Joined;
        song = entry;
        showSong();
        if (newCover) switchCover(entry.Cover);
        if (coverTimer) ownCover();
        if (lookupTimer) lookup();
        touched = false;
        status("On screen. For the next song, press Edit and change the names.");
        document.activeElement.blur();
    }

    /** Shows a song that the browser extension found in the music tab. */
    function showFound(found) {
        putFound(found);
        if (!found.others) return;
        const mine = song.Audio;
        settleNames(found).then((names) => {
            // Only when this song is still there, and you did not change the names yourself
            if (!names || names === found || !song || song.Audio !== mine || song.Artist !== found.artist || song.Title !== found.title) return;
            putFound({ ...found, ...names });
        });
    }
    function putFound(found) {
        const isVideo = /youtube|soundcloud/.test(found.site) && !/^music\./.test(found.site);
        song = {
            Artist: found.artist, Title: found.title, Additional: found.additional || false, Joined: true,
            Audio: tabShare.newId(), Cover: found.cover || NO_COVER, Genre: matchGenre(found.genre, knownGenres()) || "Default"
        };
        showSong();
        switchCover(song.Cover);
        if (!panel.hidden && !el("linkUrlRow").hidden) return findMissing(song); // you are busy with a link: leave that alone
        if (!current) picker.fill(settings.genreColors);
        setTabMode(true);
        // A better cover than a video picture is welcome, and visitors may know the genre better
        showDetails("", song.Audio, found, song, "", { keepCover: Boolean(found.cover) && !isVideo });
        el("linkShareBtn").hidden = true;
    }

    // For TV mode (tv.js): plays songs that a phone sends
    window.guestSongs = {
        /** For music-player.js: puts a song on screen that is already playing somewhere else. */
        show(entry, search) {
            guests.add(entry.Audio);
            song = entry;
            showSong();
            switchCover(entry.Cover);
            if (search) findMissing(entry);
        },
        find: (entry) => findMissing(entry),
        settleNames,
        play(entry) {
            guests.add(entry.Audio);
            window.playSong(entry);
            findMissing(entry);
        },
        /** Reads a link the same way as "Play from link" and plays it right away. */
        async playLink(src) {
            const known = songList.find((item) => item.Audio && fileKey(item.Audio) === fileKey(src));
            if (known) return window.playSong(known);
            const { audio, found, cover } = await readLink(src);
            this.play({
                Artist: found.artist || "", Title: found.title || "Unknown title", Additional: false, Audio: audio,
                Cover: cover || NO_COVER, Genre: matchGenre(found.genre, knownGenres()) || "Default"
            });
        }
    };

    // For share-song.js
    window.songLinks = {
        fileKey: (audio) => fileKey(audio),
        isSaved: (audio) => Boolean(savedLink(audio)),
        save(entry) {
            remember(entry);
            showEditButton();
        },
        /** Plays a song from someone else, without remembering it. */
        async playGuest(entry, coverInFile) {
            guests.add(entry.Audio);
            window.playSong(entry);
            if (coverInFile && isRelayed(sourceOf(entry.Audio))) {
                const found = await api(`./api/details?src=${encodeURIComponent(sourceOf(entry.Audio))}`).catch(() => ({}));
                const cover = found.cover ? await shrink(found.cover).catch(() => "") : "";
                if (!isPlaying(entry.Audio)) return;
                if (cover) updatePlaying(song, { Cover: cover });
            }
            findMissing(song);
        }
    };

    window.linkPanel = {
        showFound,
        close() {
            setOpen("");
        },
        say: (text, isError) => status(text, isError),
        /** Shows a message about sharing a tab, in an otherwise empty panel. */
        message(text, isError) {
            closeDetails();
            setOpen("link");
            setTabMode(true);
            status(text, isError);
        },
        editTab
    };

    /** Opens the panel with a saved song, to change or remove it. */
    function edit(entry) {
        setOpen("edit");
        setTabMode(false);
        const src = sourceOf(entry.Audio);
        el("linkUrl").value = src;
        showDetails(src, entry.Audio, { artist: entry.Artist, title: entry.Title }, entry);
        current.editing = true;
    }

    const sourceOf = (audio) => {
        const relayed = /^\.\/api\/stream\?src=(.+)$/.exec(audio);
        return relayed ? decodeURIComponent(relayed[1]) : audio;
    };

    const hint = () => status(isTab() ? "Fill in the names, then press Show." : savedLink(current.audio) ? "Change what you like, then press Save." : "Check the details, then press Play.");

    // Save and Remove are only for songs that are in My links
    function showOwnButtons() {
        const saved = Boolean(current && savedLink(current.audio));
        el("linkSaveBtn").hidden = el("linkRemoveBtn").hidden = !saved;
        askRemove(false);
    }

    function askRemove(asking) {
        clearTimeout(removeTimer);
        removeTimer = asking ? setTimeout(() => askRemove(false), 4000) : null;
        el("linkRemoveBtn").textContent = asking ? "Click again to remove" : "Remove";
    }

    function closeDetails() {
        clearTimeout(lookupTimer);
        clearTimeout(coverTimer);
        lookupTimer = coverTimer = null;
        current = null;
        touched = false;
        for (const id of ["linkDetails", "linkCoverRow", "linkMixRow", "linkOwnActions"]) el(id).hidden = true;
        el("linkUrl").value = "";
    }

    function setCover(url, link = "") {
        current.cover = url;
        current.coverLink = link;
        el("linkCover").src = coverSource(url);
        paintCover();
    }
    /** The logo has the colour of the genre that is chosen here. */
    function paintCover() {
        const cover = el("linkCover");
        cover.style.backgroundColor = isLogo(cover) ? logoColor(parseColor(colorOf({ Genre: picker.genre, Color: picker.colour }))) : "";
    }

    // Share links of Drive and Dropbox open a web page; this gives the image itself
    function imageAddress(link) {
        const drive = /^https:\/\/(?:drive|docs)\.google\.com\/.*(?:\/d\/|[?&]id=)([\w-]{20,})/.exec(link);
        if (drive) return `https://drive.google.com/thumbnail?id=${drive[1]}&sz=w1000`;
        if (/^https:\/\/(www\.)?dropbox\.com\//.test(link)) {
            const url = new URL(link);
            url.searchParams.delete("dl");
            url.searchParams.set("raw", "1");
            return url.href;
        }
        return link;
    }

    function loadsAsImage(address) {
        return new Promise((resolve) => {
            const image = new Image();
            const timer = setTimeout(() => resolve(false), 15000);
            image.referrerPolicy = "no-referrer";
            image.onload = () => { clearTimeout(timer); resolve(true); };
            image.onerror = () => { clearTimeout(timer); resolve(false); };
            image.src = address;
        });
    }

    /** Uses the cover link that was typed in. An empty field goes back to searching for one. */
    function ownCover() {
        clearTimeout(coverTimer);
        coverTimer = null;
        searching = applyOwnCover();
        return searching;
    }

    async function applyOwnCover() {
        const target = current;
        const link = el("linkCoverUrl").value.trim();
        if (!target) return;
        if (!link) {
            target.coverFixed = false;
            setCover("");
            return runLookup();
        }
        if (!/^https:\/\/\S+$/.test(link)) return status("The cover link has to start with https://", true);
        const address = imageAddress(link);
        target.coverFixed = true; // a search that is still running may not replace it
        status("Loading the cover...");
        const works = await loadsAsImage(address);
        if (target !== current || el("linkCoverUrl").value.trim() !== link) return; // changed meanwhile
        target.coverFixed = works || Boolean(target.cover);
        if (!works) return status("That link is not an image, or the site does not share it. Tip: right-click the image and copy the image address.", true);
        setCover(address);
        status("Cover set.");
        if (isPlaying(target.audio) && isMine(target.audio)) {
            updatePlaying(song, { Cover: address, CoverLink: undefined });
        }
    }

    // Covers inside a file can be several MB; a small square one is enough and fits in the browser's storage
    async function shrink(dataUrl) {
        const image = new Image();
        image.src = dataUrl;
        await image.decode();
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = Math.min(500, side);
        canvas.getContext("2d").drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/jpeg", 0.88);
    }

    /** Checks that the browser can play a direct link and may read its sound. */
    function checkDirect(src) {
        return new Promise((resolve, reject) => {
            const probe = new Audio();
            const stop = () => { clearTimeout(timer); probe.removeAttribute("src"); probe.load(); };
            const fail = () => { probe.onerror = null; stop(); reject(new Error("This site does not allow its songs to be played here. Google Drive and Dropbox links do work.")); };
            const timer = setTimeout(fail, 15000);
            probe.crossOrigin = "anonymous";
            probe.preload = "metadata";
            probe.onloadedmetadata = () => { probe.onerror = null; stop(); resolve(); };
            probe.onerror = fail;
            probe.src = src;
        });
    }

    function nameFromUrl(src) {
        let name = "";
        try { name = decodeURIComponent(new URL(src).pathname.split("/").pop()); } catch (_) { /* no usable name */ }
        const parts = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ").split(" - ");
        return parts.length > 1 ? { artist: parts[0], title: parts.slice(1).join(" - ") } : { artist: "", title: parts[0] };
    }

    const fileKey = (audio) => {
        let link = String(audio || "");
        try { link = decodeURIComponent(link); } catch (_) { /* keep it as it is */ }
        const id = /google\.com\/.*(?:\/d\/|[?&]id=)([\w-]{20,})/.exec(link);
        return id ? id[1] : link.replace(/^\.\/api\/stream\?src=/, "").replace(/(dropbox\.com\/[^?]+)\?.*$/, "$1");
    };

    function shareLabel(known) {
        el("linkShareBtn").textContent = known ? "Update for everyone" : "Add for everyone";
        el("linkShareBtn").title = known ? "Changes this song in the shared list" : "Adds the song to the list for everyone";
    }

    async function readLink(src) {
        const relayed = isRelayed(src);
        if (!relayed) await checkDirect(src);
        const found = relayed ? await api(`./api/details?src=${encodeURIComponent(src)}`) : nameFromUrl(src);
        const cover = found.cover ? await shrink(found.cover).catch(() => "") : "";
        return { audio: relayed ? `./api/stream?src=${encodeURIComponent(src)}` : src, found, cover };
    }

    async function load() {
        const src = el("linkUrl").value.trim();
        if (!/^https:\/\/\S+$/.test(src)) return status("Paste a complete link that starts with https://", true);

        const button = el("linkLoadBtn");
        button.disabled = true;
        status("Reading the song...");
        try {
            const same = (item) => item.Audio && fileKey(item.Audio) === fileKey(src);
            const shared = songList.find(same);
            const known = shared || savedLink(src); // loading a known song means editing it
            if (known) {
                if (!isRelayed(src)) await checkDirect(src);
                const audio = isRelayed(src) ? `./api/stream?src=${encodeURIComponent(src)}` : src;
                return showDetails(src, audio, { artist: known.Artist, title: known.Title }, known);
            }
            const { audio, found, cover } = await readLink(src);
            showDetails(src, audio, found, null, cover);
        } catch (err) {
            status(err.message, true);
        } finally {
            button.disabled = false;
        }
    }

    /** Fills the panel. "known" is the song as it was saved before, "cover" the one inside the file. */
    function showDetails(src, audio, found, known, cover = "", guessed = null) {
        clearTimeout(lookupTimer);
        clearTimeout(coverTimer);
        lookupTimer = coverTimer = null;
        lookups++; // a search for the previous song no longer counts
        current = { src, audio, cover: "", coverLink: "", coverFixed: false };
        touched = false;
        fields.artist.value = found.artist || "";
        fields.title.value = found.title || "";
        fields.additional.value = (known && known.Additional) || "";
        picker.set((known && known.Genre) || matchGenre(found.genre, knownGenres()) || "Default", known && known.Color);
        genreChosen = Boolean(known && (known.Genre !== "Default" || known.Color));
        el("linkCoverUrl").value = "";
        setCover(cover);
        if (known && known.Cover && known.Cover !== NO_COVER) {
            setCover(known.Cover, known.CoverLink);
            if (/^https:/.test(known.Cover)) el("linkCoverUrl").value = known.Cover;
        }
        current.coverFixed = Boolean(current.cover);
        if (guessed) { // nothing in here was chosen by you
            genreChosen = false;
            current.coverFixed = guessed.keepCover;
            current.spareCover = current.cover;
        }
        for (const id of ["linkDetails", "linkCoverRow", "linkOwnActions"]) el(id).hidden = false;
        showOwnButtons();
        el("linkShareBtn").hidden = !admin.active;
        shareLabel(songList.some((item) => item.Audio && fileKey(item.Audio) === fileKey(src)));
        guessMix(known);
        lookup();
        if (found.artist) hint();
        else status(isTab() ? "Fill in the names, then press Show." : "Fill in the artist, then press Play.");
    }

    // Shows a new genre or colour right away when this song is playing
    function genreChanged() {
        genreChosen = true;
        paintCover();
        if (!current || !picker.valid || !song || fileKey(song.Audio) !== fileKey(current.audio)) return;
        updatePlaying(song, { Genre: picker.genre, Color: picker.colour || undefined });
    }

    // For the genre list in the menu (genre-vote.js)
    window.ownLinks = {
        has: isMine,
        setGenre(genre, colour) {
            updatePlaying(song, { Genre: genre, Color: colour || undefined });
            if (!current || !isPlaying(current.audio)) return;
            picker.set(genre, colour);
            paintCover();
            genreChosen = true;
        },
        setMarkers(markers) {
            updatePlaying(song, { Markers: markers.length ? markers : undefined });
        },
        setSongs(songs) {
            updatePlaying(song, { Songs: songs.length ? songs : undefined });
        }
    };

    const knownGenres = () => Object.keys(settings.genreColors);

    // Looks for a cover and genre once artist and title are known
    function lookup() {
        clearTimeout(lookupTimer);
        lookupTimer = null;
        searching = runLookup();
        return searching;
    }

    async function runLookup() {
        const artist = fields.artist.value.trim();
        const title = fields.title.value.trim();
        const target = current;
        if (!target || !artist || !title || (target.coverFixed && genreChosen)) return;
        const id = ++lookups;
        const stillWanted = () => id === lookups && target === current; // false once the details have changed
        const onScreen = () => isPlaying(target.audio) && isMine(target.audio);
        // "Electronic" from a file is a start, but a subgenre is better
        const wantsGenre = () => !genreChosen && ["Default", "Electronic"].includes(picker.genre);
        hint();
        let search = null;
        const web = () => (search = search || searchWeb(artist, title));

        async function cover() {
            if (target.coverFixed) return;
            const found = await web();
            if (!stillWanted() || target.coverFixed) return; // a cover from the file or from you always wins
            setCover(found.cover || target.spareCover || "", found.link);
            // Play was pressed before the search was done: update the song on screen too
            if (found.cover && onScreen()) updatePlaying(song, { Cover: found.cover, CoverLink: found.link || undefined });
        }
        async function genre() {
            if (!wantsGenre()) return;
            const found = await findGenre({ artist, title, additional: fields.additional.value.trim() }, knownGenres(), web);
            if (!found || !stillWanted() || !wantsGenre() || found === picker.genre) return;
            picker.set(found);
            paintCover();
            if (onScreen()) updatePlaying(song, { Genre: found });
        }
        await Promise.allSettled([cover(), genre()]); // nothing found: it stays as it is
    }

    for (const field of [fields.artist, fields.title]) {
        field.addEventListener("input", () => {
            clearTimeout(lookupTimer);
            lookupTimer = setTimeout(lookup, 900);
        });
    }
    el("linkCoverUrl").addEventListener("input", () => {
        clearTimeout(coverTimer);
        coverTimer = setTimeout(ownCover, 700);
    });
    el("linkCover").addEventListener("error", () => {
        if (current && current.cover) setCover("");
    });

    // "This is a mix" follows the length of the song, until you choose
    let mixChosen = false;
    function guessMix(known) {
        const target = current;
        mixChosen = Boolean(known && typeof known.Mix === "boolean");
        el("linkMixRow").hidden = isTab();
        el("linkMix").checked = window.mixSongs.isMix(known, isPlaying(target.audio) ? audioEl.duration : NaN);
        if (mixChosen || isTab() || isPlaying(target.audio)) return;
        const probe = new Audio();
        probe.preload = "metadata";
        probe.onloadedmetadata = () => {
            if (target === current && !mixChosen) el("linkMix").checked = window.mixSongs.isMix(known, probe.duration);
            probe.removeAttribute("src");
            probe.load();
        };
        probe.src = target.audio;
    }
    audioEl.addEventListener("durationchange", () => {
        if (current && !mixChosen && !isTab() && isPlaying(current.audio)) el("linkMix").checked = window.mixSongs.isMix(song, audioEl.duration);
    });
    el("linkMix").addEventListener("change", () => {
        mixChosen = true;
        if (current && isPlaying(current.audio) && isMine(current.audio)) updatePlaying(song, { Mix: el("linkMix").checked });
    });

    /** The genre switches and the songs in a mix: this panel does not change them, so they have to come along. */
    function keptParts(audio) {
        const known = isPlaying(audio) ? song : savedLink(audio) || songList.find((item) => item.Audio && fileKey(item.Audio) === fileKey(audio));
        return known ? { Markers: known.Markers, Songs: known.Songs, Mix: known.Mix } : {};
    }

    function details() {
        const title = fields.title.value.trim();
        if (!title) {
            status("Fill in a title first.", true);
            return null;
        }
        if (!picker.valid) {
            status("That is not a colour code. Use six characters, like #FF8800.", true);
            return null;
        }
        return {
            Artist: fields.artist.value.trim(),
            Title: title,
            Additional: fields.additional.value.trim() || false,
            Audio: current.audio,
            Cover: current.cover || NO_COVER,
            Genre: picker.genre,
            Color: picker.colour || undefined,
            CoverLink: current.coverLink || undefined,
            ...keptParts(current.audio),
            ...(mixChosen ? { Mix: el("linkMix").checked } : {})
        };
    }

    el("linkLoadBtn").addEventListener("click", load);
    el("linkUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });

    el("linkPlayBtn").addEventListener("click", () => {
        if (current && isTab()) return showTab();
        const entry = current && details();
        if (!entry) return;
        window.playSong(entry);
        remember(entry);
        if (coverTimer) ownCover();
        if (lookupTimer) lookup(); // the details were only just typed: search right away
        status("Playing. You can find it again under My links.");
        showOwnButtons();
        document.activeElement.blur(); // lets the menu fade out again
    });

    el("linkSaveBtn").addEventListener("click", () => {
        const entry = current && details();
        const saved = entry && savedLink(current.audio);
        if (!saved) return;
        entry.Audio = saved.Audio;
        links = links.map((item) => (item === saved ? entry : item));
        saveLinks();
        if (isPlaying(entry.Audio)) showOnScreen(entry);
        showLinks();
        if (coverTimer) ownCover();
        if (lookupTimer) lookup();
        askRemove(false);
        touched = false;
        status("Saved in this browser.");
        document.activeElement.blur();
    });

    el("linkRemoveBtn").addEventListener("click", () => {
        const saved = current && savedLink(current.audio);
        if (!saved) return;
        if (!removeTimer) return askRemove(true); // the first click only asks
        links = links.filter((item) => item !== saved);
        saveLinks();
        const wasSelected = select.value.startsWith("link:") && isPlaying(saved.Audio);
        showLinks();
        if (wasSelected) select.value = "";
        askRemove(false);
        closeDetails();
        status("Removed from My links. The file itself is not touched.");
        document.activeElement.blur();
    });

    el("linkShareBtn").addEventListener("click", async () => {
        if (!current || !details()) return;
        if (!fields.artist.value.trim()) return status("Fill in the artist first.", true);
        const button = el("linkShareBtn");
        button.disabled = true;
        try {
            if (lookupTimer) lookup();
            if (coverTimer) ownCover();
            status("Looking for the cover...");
            await searching;
            status("Adding...");
            const entry = details();
            const { updated } = await api("./api/link", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    src: current.src, artist: entry.Artist, title: entry.Title,
                    additional: entry.Additional || "", genre: entry.Genre, color: entry.Color, markers: entry.Markers, mix: entry.Mix, songs: entry.Songs, cover: current.cover, coverLink: current.coverLink
                })
            });
            const own = savedLink(entry.Audio);
            if (own) {
                Object.assign(own, entry, { Audio: own.Audio }); // your own copy follows along
                saveLinks();
                showLinks();
            }
            if (isPlaying(entry.Audio)) showOnScreen(entry);
            status(updated ? "Updated. The list changes within a few seconds." : "Added. It appears in the list within a few seconds.");
            shareLabel(true);
        } catch (err) {
            admin.refresh(); // hides the button when the login has ended
            status(err.message, true);
        } finally {
            button.disabled = false;
        }
    });

    audioEl.addEventListener("error", () => {
        if (song && audioEl.getAttribute("src") && links.some((item) => item.Audio === song.Audio)) {
            if (panel.hidden || !current) edit(savedLink(song.Audio)); // to look at the link or remove the song
            status("This song could not be played. Is it still shared as \"Anyone with the link\"?", true);
        }
    });
})();
