// Genre switch markers: spots in a song where it goes on in the colour of another genre.
// A song keeps them as Markers: [{ Time, Fade, Genre, Color }], in seconds. The start of the song is not in that list:
// that is the genre of the song itself. Shared by the visualizer and the server.
(function (root) {
    "use strict";
    const MAX_FADE = 10;
    const DEFAULT_FADE = 1;
    const MAX_TIME = 86400;

    const round = (value) => Math.round(value * 100) / 100;

    /** Only what a marker needs, in order of time and with one marker per moment. Anything can come in here. */
    function cleanMarkers(list) {
        const byTime = new Map();
        for (const item of Array.isArray(list) ? list : []) {
            const time = item ? round(Number(item.Time)) : 0;
            if (!(time > 0 && time <= MAX_TIME)) continue;
            const fade = item.Fade === undefined || item.Fade === null || item.Fade === "" ? NaN : Number(item.Fade);
            const marker = {
                Time: time,
                Fade: Number.isFinite(fade) ? round(Math.max(0, Math.min(MAX_FADE, fade))) : DEFAULT_FADE,
                Genre: (typeof item.Genre === "string" && item.Genre.trim().slice(0, 100)) || "Default"
            };
            if (/^#[0-9a-f]{6}$/i.test(item.Color)) marker.Color = item.Color.toUpperCase();
            byTime.set(time, marker);
        }
        return [...byTime.values()].sort((a, b) => a.Time - b.Time);
    }

    /** The number of the last marker that has been reached, -1 before the first one. */
    function markerAt(markers, time) {
        let index = -1;
        while (index + 1 < markers.length && markers[index + 1].Time <= time) index++;
        return index;
    }

    /**
     * Which colours are on screen at this time: { from, to, mix }. from and to are numbers of markers (-1: the start).
     * A fade ends on its marker, and never starts before the marker in front of it.
     */
    function mixAt(markers, time) {
        const from = markerAt(markers, time);
        const next = markers[from + 1];
        if (!next) return { from, to: from, mix: 0 };
        const begin = Math.max(next.Time - next.Fade, from < 0 ? 0 : markers[from].Time);
        return time > begin ? { from, to: from + 1, mix: (time - begin) / (next.Time - begin) } : { from, to: from, mix: 0 };
    }

    // In a link: "45_1_DNB*118.5_0.5_.FF8800", with a dot in front of a custom colour
    const packMarkers = (markers) => cleanMarkers(markers)
        .map((item) => `${item.Time}_${item.Fade}_${item.Color ? `.${item.Color.slice(1)}` : encodeURIComponent(item.Genre).replace(/\*/g, "%2A")}`).join("*");

    function unpackMarkers(text) {
        return cleanMarkers(String(text || "").split("*").map((part) => {
            const [, Time, Fade, name] = /^([\d.]+)_([\d.]+)_(.+)$/.exec(part) || [];
            if (!name) return null;
            if (name.startsWith(".")) return { Time, Fade, Genre: "Default", Color: `#${name.slice(1)}` };
            try { return { Time, Fade, Genre: decodeURIComponent(name) }; } catch (_) { return null; }
        }));
    }

    const api = { MAX_FADE, DEFAULT_FADE, cleanMarkers, markerAt, mixAt, packMarkers, unpackMarkers };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.genreMarkers = api;
})(typeof window !== "undefined" ? window : globalThis);
