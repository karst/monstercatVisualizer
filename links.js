// "Play from link": songs from Google Drive, Dropbox or a direct link.
// Links you play are remembered in this browser only. With the upload password a link can be added for everyone.
(() => {
    "use strict";
    const STORAGE = "myLinks";
    const MAX_LINKS = 50;
    const NO_COVER = "./cover/mcat.png";
    const el = (id) => document.getElementById(id);
    const panel = el("linkPanel");
    const select = el("trackSelect");
    const fields = { artist: el("linkArtist"), title: el("linkTitle"), additional: el("linkAdditional"), genre: el("linkGenre") };

    let current = null; // { src, audio, cover, coverLink, coverFixed } of the loaded link
    let lookups = 0;
    let lookupTimer = null;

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
        links = [entry, ...links.filter((item) => item.Audio !== entry.Audio)].slice(0, MAX_LINKS);
        try {
            localStorage.setItem(STORAGE, JSON.stringify(links));
        } catch (_) { /* storage is full or blocked: the song still plays */ }
        showLinks();
    }

    function showLinks() {
        const old = select.querySelector("optgroup");
        if (old) old.remove();
        if (!links.length) return;
        const group = document.createElement("optgroup");
        group.label = "My links (only in this browser)";
        links.forEach((item, i) => {
            const option = document.createElement("option");
            option.value = `link:${i}`;
            option.textContent = [item.Artist, item.Title].filter(Boolean).join(" - ");
            group.appendChild(option);
        });
        select.appendChild(group);
        const playing = song ? links.findIndex((item) => item.Audio === song.Audio) : -1;
        if (playing >= 0) select.value = `link:${playing}`;
    }
    document.addEventListener("tracklist", showLinks);

    select.addEventListener("change", () => {
        const match = /^link:(\d+)$/.exec(select.value);
        if (match && links[match[1]]) window.playSong(links[match[1]]);
    });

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
        panel.hidden = !panel.hidden;
        el("openLinkBtn").setAttribute("aria-expanded", String(!panel.hidden));
        if (!panel.hidden) {
            fields.genre.replaceChildren(...Object.keys(settings.genreColors).map((name) => new Option(name, name)));
            el("linkUrl").focus();
        }
    });

    function setCover(url, link = "") {
        current.cover = url;
        current.coverLink = link;
        el("linkCover").src = url || NO_COVER;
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

    async function load() {
        const src = el("linkUrl").value.trim();
        if (!/^https:\/\/\S+$/.test(src)) return status("Paste a complete link that starts with https://", true);

        const button = el("linkLoadBtn");
        button.disabled = true;
        status("Reading the song...");
        try {
            const relayed = isRelayed(src);
            if (!relayed) await checkDirect(src);
            const found = relayed ? await api(`./api/details?src=${encodeURIComponent(src)}`) : nameFromUrl(src);
            current = { src, audio: relayed ? `./api/stream?src=${encodeURIComponent(src)}` : src, cover: "", coverLink: "", coverFixed: false };
            fields.artist.value = found.artist || "";
            fields.title.value = found.title || "";
            fields.additional.value = "";
            fields.genre.value = matchGenre(found.genre) || "Default";
            fields.genre.dataset.chosen = "";
            setCover("");
            if (found.cover) {
                setCover(await shrink(found.cover).catch(() => ""));
                current.coverFixed = Boolean(current.cover);
            }
            el("linkDetails").hidden = false;
            el("linkActions").hidden = false;
            status(found.artist ? "Check the details, then press Play." : "Fill in the artist, then press Play.");
            lookup();
        } catch (err) {
            status(err.message, true);
        } finally {
            button.disabled = false;
        }
    }

    // Finds the closest genre of this website for a genre name from elsewhere
    function matchGenre(name) {
        const plain = (text) => String(text || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
        const wanted = plain(name);
        if (!wanted) return "";
        const known = Object.keys(settings.genreColors).filter((genre) => genre !== "Default");
        const exact = known.find((genre) => plain(genre) === wanted);
        if (exact) return exact;
        const aliases = [
            [/drumandbass|drumnbass|dnb|jungle|liquid/, "DNB"], [/hardcore|hardstyle|harddance|gabber/, "HardDance"],
            [/drumstep/, "Drumstep"], [/dubstep|riddim|brostep/, "Dubstep"], [/futurebass/, "FutureBass"], [/glitch/, "GlitchHop"],
            [/nudisco|disco/, "NuDisco"], [/trance/, "Trance"], [/trap/, "Trap"], [/breaks|breakbeat/, "Breaks"], [/techno/, "Techno"],
            [/electrohouse|complextro|electro$/, "Electro"], [/house/, "House"], [/electronic|dance|edm/, "Electronic"]
        ];
        const alias = aliases.find(([pattern, genre]) => pattern.test(wanted) && known.includes(genre));
        return alias ? alias[1] : "";
    }

    // Looks for a cover and genre once artist and title are known
    async function lookup() {
        const artist = fields.artist.value.trim();
        const title = fields.title.value.trim();
        const target = current;
        if (!target || !artist || !title || target.coverFixed) return;
        const id = ++lookups;
        status("Check the details, then press Play.");
        try {
            const found = await api(`./api/lookup?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`);
            if (id !== lookups || target !== current) return; // the details have changed since
            setCover(found.cover, found.link);
            const genre = matchGenre(found.genre);
            if (genre && !fields.genre.dataset.chosen && fields.genre.value === "Default") fields.genre.value = genre;
        } catch (_) { /* no cover found: the default one stays */ }
    }

    for (const field of [fields.artist, fields.title]) {
        field.addEventListener("input", () => {
            clearTimeout(lookupTimer);
            lookupTimer = setTimeout(lookup, 900);
        });
    }
    fields.genre.addEventListener("change", () => { fields.genre.dataset.chosen = "yes"; });
    el("linkCover").addEventListener("error", () => {
        if (current && current.cover) setCover("");
    });

    function details() {
        const title = fields.title.value.trim();
        if (!title) {
            status("Fill in a title first.", true);
            return null;
        }
        return {
            Artist: fields.artist.value.trim(),
            Title: title,
            Additional: fields.additional.value.trim() || false,
            Audio: current.audio,
            Cover: current.cover || NO_COVER,
            Genre: fields.genre.value,
            CoverLink: current.coverLink || undefined
        };
    }

    el("linkLoadBtn").addEventListener("click", load);
    el("linkUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });

    el("linkPlayBtn").addEventListener("click", () => {
        const entry = current && details();
        if (!entry) return;
        window.playSong(entry);
        remember(entry);
        status("Playing. You can find it again under My links.");
        document.activeElement.blur(); // lets the menu fade out again
    });

    el("linkShareBtn").addEventListener("click", async () => {
        const entry = current && details();
        if (!entry) return;
        if (!entry.Artist) return status("Fill in the artist first.", true);
        const button = el("linkShareBtn");
        button.disabled = true;
        status("Adding...");
        try {
            await api("./api/link", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    password: el("linkPassword").value, src: current.src, artist: entry.Artist, title: entry.Title,
                    additional: entry.Additional || "", genre: entry.Genre, cover: current.cover, coverLink: current.coverLink
                })
            });
            status("Added. It appears in the list within a few seconds.");
        } catch (err) {
            status(err.message, true);
        } finally {
            button.disabled = false;
        }
    });

    audioEl.addEventListener("error", () => {
        if (song && audioEl.getAttribute("src") && links.some((item) => item.Audio === song.Audio)) {
            panel.hidden = false;
            status("This song could not be played. Is it still shared as \"Anyone with the link\"?", true);
        }
    });
})();
