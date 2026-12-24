// The genre list with a "Custom colour" choice, shared by the visualizer menu, the upload page and the edit page.
(function (root) {
    "use strict";
    const CUSTOM = "__custom";

    // Genres that Monstercat added later. They work without changing settings.js; a colour in settings.js wins.
    const NEW_GENRES = { Garage: "#DD51DD" };
    const withNewGenres = (genreColors) => ({ ...genreColors, ...Object.fromEntries(Object.entries(NEW_GENRES).filter(([name]) => !(name in genreColors))) });
    if (typeof settings !== "undefined" && settings.genreColors) settings.genreColors = withNewGenres(settings.genreColors);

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

    const api = { createGenrePicker, parseHex, trackLabel, withNewGenres };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else Object.assign(root, api);
})(typeof window !== "undefined" ? window : globalThis);
