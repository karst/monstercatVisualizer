// The genre list with a "Custom colour" choice, shared by the visualizer menu, the upload page and the edit page.
(function (root) {
    "use strict";
    const CUSTOM = "__custom";

    // Genres that Monstercat added later. They work without changing settings.js; a colour in settings.js wins.
    // The RGB ones are no real genres: the visualizer draws them as a turning colour wheel. Their colour here is for places that show one colour.
    const NEW_GENRES = { Garage: "#DD51DD", RGB: "#FF00C8", "RGB Pastel": "#FFA8E4" };
    const withNewGenres = (genreColors) => ({ ...genreColors, ...Object.fromEntries(Object.entries(NEW_GENRES).filter(([name]) => !(name in genreColors))) });
    if (typeof settings !== "undefined" && settings.genreColors) settings.genreColors = withNewGenres(settings.genreColors);

    // Names from elsewhere, and the genre of this website they belong to. The first match counts.
    const ALIASES = [
        [/drumstep/, "Drumstep"], [/drumandbass|drumnbass|drumbass|dnb|jungle(?!terror)|liquid|neurofunk|jumpup/, "DNB"],
        [/hardcore|hardstyle|harddance|gabber|frenchcore|rawstyle|rawphoric|hardpsy|hardtek/, "HardDance"],
        [/dubstep|riddim|brostep|chillstep|moombahcore/, "Dubstep"], [/futurebass|kawaii/, "FutureBass"], [/glitch|neurohop/, "GlitchHop"],
        [/disco|indiedance/, "NuDisco"], [/trance|handsup/, "Trance"], [/trap|twerk/, "Trap"], [/breaks|breakbeat/, "Breaks"],
        [/garage|2step|ukg/, "Garage"], [/techno/, "Techno"], [/electrohouse|complextro|electro$/, "Electro"], [/house|futurerave|futurebounce/, "House"]
    ];
    const ELECTRONIC = /electro|dance(?!hall)|edm|synth|techno|house|trance|step$|rave|ambient|chillout|downtempo|idm|phonk|midtempo|moombah|jersey|jungle|bass$|wave$|chiptune|bigbeat/;
    const OTHER = /punk|metal|rock|garagerock|latino|folk|jazz|country|classical/; // "post-hardcore punk" is no hard dance
    const plain = (text) => String(text || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

    const isElectronic = (name) => !OTHER.test(plain(name)) && (ELECTRONIC.test(plain(name)) || ALIASES.some(([pattern]) => pattern.test(plain(name))));

    /** The genre of this website for a genre name from elsewhere, or "". known: the genres of this website. */
    function matchGenre(name, known) {
        const wanted = plain(name);
        if (!wanted) return "";
        const exact = known.find((genre) => genre !== "Default" && plain(genre) === wanted);
        if (exact) return exact;
        if (OTHER.test(wanted)) return "";
        const alias = ALIASES.find(([pattern, genre]) => pattern.test(wanted) && known.includes(genre));
        return alias ? alias[1] : isElectronic(name) && known.includes("Electronic") ? "Electronic" : "";
    }

    /** "f80", "#ff8800" and " #FF8800 " all become "#FF8800". Empty when it is not a colour code. */
    function parseHex(text) {
        const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text || "").trim());
        if (!match) return "";
        const code = match[1].length === 3 ? match[1].replace(/./g, "$&$&") : match[1];
        return `#${code.toUpperCase()}`;
    }

    /** "Artist - Title (Additional)" */
    function trackLabel(song) {
        const extra = String(song.Additional || "").trim();
        const name = [song.Artist, song.Title].filter(Boolean).join(" - ");
        if (!extra) return name;
        return `${name} ${/^[([]/.test(extra) ? extra : `(${extra})`}`;
    }

    function createGenrePicker(select, onChange = () => {}) {
        const row = document.createElement("div");
        row.className = "colour-row";
        row.style.cssText = "display: flex; gap: 8px;";
        row.hidden = true;
        const swatch = document.createElement("input");
        swatch.type = "color";
        swatch.setAttribute("aria-label", "Pick a colour");
        swatch.style.cssText = "flex: none; width: 48px; height: auto; padding: 2px; cursor: pointer;";
        const code = document.createElement("input");
        code.type = "text";
        code.placeholder = "Colour code, e.g. #FF8800";
        code.maxLength = 9;
        code.setAttribute("aria-label", "Colour code");
        code.style.cssText = "flex: 1; min-width: 0;";
        row.append(swatch, code);
        select.after(row);

        let genre = "Default"; // stays known while a custom colour is used
        let colours = {};

        function show() {
            const custom = select.value === CUSTOM;
            row.hidden = !custom;
            row.style.display = custom ? "flex" : "none";
        }

        const picker = {
            fill(genreColors) {
                colours = withNewGenres(genreColors);
                select.replaceChildren(...Object.keys(colours).map((name) => new Option(name, name)), new Option("Custom colour...", CUSTOM));
                picker.set(genre);
            },
            set(newGenre, colour) {
                genre = newGenre in colours ? newGenre : "Default";
                const hex = parseHex(colour);
                select.value = hex ? CUSTOM : genre;
                code.value = hex;
                if (hex) swatch.value = hex.toLowerCase();
                show();
            },
            get genre() { return genre; },
            get isCustom() { return select.value === CUSTOM; },
            /** The custom colour, or empty when a genre is chosen or the code is not valid. */
            get colour() { return picker.isCustom ? parseHex(code.value) : ""; },
            get valid() { return !picker.isCustom || Boolean(picker.colour); }
        };

        select.addEventListener("change", () => {
            if (picker.isCustom) {
                // Start from the colour of the genre that was chosen
                if (!parseHex(code.value)) code.value = parseHex(colours[genre]) || "#FFFFFF";
                swatch.value = parseHex(code.value).toLowerCase();
                show();
                code.focus();
                code.select();
            } else {
                genre = select.value;
                show();
            }
            onChange();
        });
        swatch.addEventListener("input", () => {
            code.value = swatch.value.toUpperCase();
            onChange();
        });
        code.addEventListener("input", () => {
            if (picker.colour) {
                swatch.value = picker.colour.toLowerCase();
                onChange();
            }
        });
        return picker;
    }

    // A song without a cover shows the logo, in the colour of its genre. In the song list that is still cover/mcat.png.
    const LOGO = "./logo.png"; // white on transparent
    const coverSource = (cover) => (!cover || /(^|\/)cover\/mcat\.png$/.test(cover) ? LOGO : cover);
    const isLogo = (image) => (image.getAttribute("src") || "").endsWith("/logo.png");
    /** The colour behind the logo. White and other very light colours get darker, or the logo would disappear. */
    function logoColor(rgb) {
        const dim = Math.min(1, 193 / Math.max(1, Math.min(...rgb)));
        return `rgb(${rgb.map((v) => Math.round(v * dim)).join(",")})`;
    }

    const api = { coverSource, isLogo, logoColor, createGenrePicker, parseHex, trackLabel, withNewGenres, matchGenre, isElectronic };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else Object.assign(root, api);
})(typeof window !== "undefined" ? window : globalThis);
