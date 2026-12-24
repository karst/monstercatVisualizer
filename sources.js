// Songs from links: passes audio from Google Drive and Dropbox through to the browser without storing it,
// reads the details from the file, and looks up missing covers. Used by upload-server.js.
"use strict";
const { Readable } = require("stream");
const { searchWikis } = require("./find-genre");

const MAX_BYTES = 400 * 1024 * 1024;
const MAX_STREAMS = 40;
const TAG_BYTES = 6 * 1024 * 1024;
const AUDIO_TYPES = {
    mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg",
    opus: "audio/ogg", m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", weba: "audio/webm"
};
// The server only ever connects to these hosts, also after a redirect
const HOSTS = /(^|\.)(drive\.google\.com|docs\.google\.com|googleusercontent\.com|drive\.usercontent\.google\.com|www\.googleapis\.com|dropbox\.com|dropboxusercontent\.com)$/;

class SourceError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

/** Turns a share link into the address of the file itself. Null when the site is not supported. */
function resolveLink(link, apiKey) {
    let url;
    try { url = new URL(String(link).trim()); } catch (_) { return null; }
    if (url.protocol !== "https:") return null;

    if (/^(drive|docs)\.google\.com$/.test(url.hostname)) {
        const match = /\/file\/(?:u\/\d+\/)?d\/([\w-]{20,100})/.exec(url.pathname);
        const id = match ? match[1] : url.searchParams.get("id");
        if (!id || !/^[\w-]{20,100}$/.test(id)) return null;
        const file = apiKey
            ? new URL(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`)
            : new URL(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
        const resourceKey = url.searchParams.get("resourcekey");
        if (resourceKey) file.searchParams.set("resourcekey", resourceKey);
        return file.href;
    }
    if (/^(www\.)?dropbox\.com$/.test(url.hostname) && /^\/(s|scl\/fi)\//.test(url.pathname)) {
        url.searchParams.delete("raw");
        url.searchParams.set("dl", "1");
        return url.href;
    }
    return null;
}

/** The same file gives the same key, whatever else is in the share link. Also takes a saved "./api/stream?src=" address. */
function linkKey(audio) {
    const text = String(audio || "");
    const saved = /^\.\/api\/stream\?src=(.+)$/.exec(text);
    let link = text;
    try { link = saved ? decodeURIComponent(saved[1]) : text; } catch (_) { /* keep it as it is */ }
    const file = resolveLink(link);
    if (!file) return link;
    const url = new URL(file);
    return url.searchParams.get("id") || url.pathname;
}

function fileName(headers) {
    const value = headers.get("content-disposition") || "";
    const extended = /filename\*=(?:UTF-8|utf-8)''([^;]+)/.exec(value);
    if (extended) {
        try { return decodeURIComponent(extended[1]); } catch (_) { /* use the plain name */ }
    }
    const plain = /filename="?([^";]+)"?/.exec(value);
    return plain ? plain[1] : "";
}

function audioType(headers) {
    const type = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (type.startsWith("audio/")) return type;
    const ext = /\.([a-z0-9]+)$/i.exec(fileName(headers));
    return (ext && AUDIO_TYPES[ext[1].toLowerCase()]) || null;
}

/** "Artist - Title (VIP).mp3" -> { artist, title } */
function parseFileName(name) {
    const base = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ")
        .replace(/(\s*\(\d+\)|-\d)$/, "") // copy numbers: "Song (1)", "Song-1"
        .replace(/\s+/g, " ").trim();
    const parts = base.split(/\s+[-–—]\s+/);
    if (parts.length < 2) return { artist: "", title: base };
    return { artist: parts[0], title: parts.slice(1).join(" - ") };
}

// ---- Tags inside the file ----

function decodeText(buffer) {
    const encoding = buffer[0];
    const body = buffer.subarray(1);
    let text;
    if (encoding === 1 || encoding === 2) {
        const bigEndian = encoding === 2 || (body[0] === 0xfe && body[1] === 0xff);
        text = new TextDecoder(bigEndian ? "utf-16be" : "utf-16le").decode(body);
    } else {
        text = new TextDecoder(encoding === 3 ? "utf-8" : "latin1").decode(body);
    }
    return text.replace(/^\ufeff/, "").split("\0")[0].trim();
}

function image(data) {
    if (data.length < 100) return "";
    const type = data[0] === 0xff && data[1] === 0xd8 ? "image/jpeg"
        : data[0] === 0x89 && data[1] === 0x50 ? "image/png" : null;
    return type ? `data:${type};base64,${Buffer.from(data).toString("base64")}` : "";
}

function readId3(buffer) {
    const tags = {};
    const version = buffer[3];
    const size = (n) => (buffer[n] << 21) | (buffer[n + 1] << 14) | (buffer[n + 2] << 7) | buffer[n + 3];
    if (version < 3) return tags;
    const end = Math.min(buffer.length, 10 + size(6));
    let at = 10;
    if (buffer[5] & 0x40) at += version === 4 ? size(10) : buffer.readUInt32BE(10) + 4;
    while (at + 10 < end) {
        const id = buffer.toString("latin1", at, at + 4);
        if (!/^[A-Z0-9]{4}$/.test(id)) break;
        const length = version === 4 ? size(at + 4) : buffer.readUInt32BE(at + 4);
        const body = buffer.subarray(at + 10, at + 10 + length);
        if (length <= 0 || at + 10 + length > end) break;
        if (id === "TPE1") tags.artist = decodeText(body);
        if (id === "TIT2") tags.title = decodeText(body);
        if (id === "TCON") tags.genre = decodeText(body);
        if (id === "APIC" && !tags.cover) {
            const start = Math.max(body.indexOf(Buffer.from([0xff, 0xd8, 0xff])), -1);
            const png = body.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
            const from = [start, png].filter((n) => n >= 0).sort((a, b) => a - b)[0];
            if (from !== undefined) tags.cover = image(body.subarray(from));
        }
        at += 10 + length;
    }
    return tags;
}

function readFlac(buffer) {
    const tags = {};
    let at = 4;
    for (let last = false; !last && at + 4 < buffer.length;) {
        last = Boolean(buffer[at] & 0x80);
        const type = buffer[at] & 0x7f;
        const length = buffer.readUIntBE(at + 1, 3);
        const body = buffer.subarray(at + 4, at + 4 + length);
        if (body.length < length) break;
        if (type === 4) {
            let p = 4 + body.readUInt32LE(0);
            const count = body.readUInt32LE(p);
            p += 4;
            for (let i = 0; i < count && p + 4 <= body.length; i++) {
                const n = body.readUInt32LE(p);
                const [key, ...value] = body.toString("utf8", p + 4, p + 4 + n).split("=");
                const name = key.toLowerCase();
                if (["artist", "title", "genre"].includes(name) && !tags[name]) tags[name] = value.join("=").trim();
                p += 4 + n;
            }
        }
        if (type === 6 && !tags.cover) {
            let p = 4;
            p += 4 + body.readUInt32BE(p);
            p += 4 + body.readUInt32BE(p) + 16;
            tags.cover = image(body.subarray(p + 4, p + 4 + body.readUInt32BE(p)));
        }
        at += 4 + length;
    }
    return tags;
}

function readWav(buffer) {
    for (let at = 12; at + 8 < buffer.length;) {
        const id = buffer.toString("latin1", at, at + 4);
        const length = buffer.readUInt32LE(at + 4);
        const body = buffer.subarray(at + 8, at + 8 + length);
        if (id.toLowerCase() === "id3 " && body.toString("latin1", 0, 3) === "ID3") return readId3(body);
        if (id === "LIST" && body.toString("latin1", 0, 4) === "INFO") {
            const names = { IART: "artist", INAM: "title", IGNR: "genre" };
            const tags = {};
            for (let p = 4; p + 8 <= body.length;) {
                const n = body.readUInt32LE(p + 4);
                const name = names[body.toString("latin1", p, p + 4)];
                if (name) tags[name] = body.toString("utf8", p + 8, p + 8 + n).split("\0")[0].trim();
                p += 8 + n + (n % 2);
            }
            return tags;
        }
        at += 8 + length + (length % 2);
    }
    return {};
}

function readTags(buffer) {
    try {
        const magic = buffer.toString("latin1", 0, 4);
        if (magic.startsWith("ID3")) return readId3(buffer);
        if (magic === "fLaC") return readFlac(buffer);
        if (magic === "RIFF") return readWav(buffer);
    } catch (_) { /* damaged tags: go on without them */ }
    return {};
}

// ---- Cover lookup ----

const simplify = (text) => String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\b(feat|ft)\b.*$/, " ").replace(/[^a-z0-9]+/g, " ").trim();

// Close enough to be the same song; a wrong cover is worse than none
function sameSong(wanted, found) {
    const title = simplify(wanted.title);
    const foundTitle = simplify(found.title);
    if (!title || !foundTitle || !(title === foundTitle || title.startsWith(`${foundTitle} `))) return false;
    const artists = simplify(found.artist).split(" ");
    return simplify(wanted.artist).split(" ").some((word) => word.length > 2 && artists.includes(word));
}

function createSources({ fetch = globalThis.fetch, apiKey = "" } = {}) {
    let streams = 0;

    async function open(link, headers, signal) {
        let url = resolveLink(link, apiKey);
        if (!url) throw new SourceError("This link is not supported. Use a share link to one file on Google Drive or Dropbox.");
        for (let hop = 0; hop < 6; hop++) {
            const target = new URL(url);
            if (target.protocol !== "https:" || !HOSTS.test(target.hostname)) throw new SourceError("The link leads to an unknown site.", 502);
            const response = await fetch(url, { headers: { ...headers, "Accept-Encoding": "identity" }, redirect: "manual", signal });
            if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
                await response.body?.cancel();
                url = new URL(response.headers.get("location"), url).href;
                continue;
            }
            const type = response.ok ? audioType(response.headers) : null;
            if (!type) {
                await response.body?.cancel();
                if (response.status === 416) throw new SourceError("Requested part does not exist.", 416);
                throw new SourceError(response.ok || [401, 403, 404].includes(response.status)
                    ? "No audio file found. Is it shared as \"Anyone with the link\"? Google also blocks files for a while when they are played very often."
                    : `The other site answered with an error (${response.status}).`, 502);
            }
            return { response, type };
        }
        throw new SourceError("The link redirects too often.", 502);
    }

    /** GET /api/stream?src=... */
    async function stream(req, res, link) {
        if (streams >= MAX_STREAMS) throw new SourceError("Too many songs are playing right now.", 503);
        streams++;
        const abort = new AbortController();
        res.on("close", () => { streams--; abort.abort(); });
        const range = /^bytes=\d*-\d*$/.test(req.headers.range || "") ? { Range: req.headers.range } : {};
        const { response, type } = await open(link, range, abort.signal);

        const total = Number((response.headers.get("content-range") || "").split("/")[1] || response.headers.get("content-length") || 0);
        if (total > MAX_BYTES) {
            abort.abort();
            throw new SourceError("This file is too large (400 MB at most).", 413);
        }
        const headers = {
            "Content-Type": type,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
            "Accept-Ranges": response.headers.get("accept-ranges") || (response.status === 206 ? "bytes" : "none")
        };
        for (const name of ["content-length", "content-range"]) {
            if (response.headers.get(name)) headers[name] = response.headers.get(name);
        }
        res.writeHead(response.status, headers);
        const body = Readable.fromWeb(response.body);
        body.on("error", () => res.destroy());
        body.pipe(res);
    }

    /** What the file itself says about the song. */
    async function details(link) {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), 20000);
        try {
            const { response } = await open(link, { Range: `bytes=0-${TAG_BYTES - 1}` }, abort.signal);
            const chunks = [];
            let size = 0;
            for await (const chunk of response.body) {
                chunks.push(chunk);
                size += chunk.length;
                const head = chunks[0];
                // Only ID3 and FLAC files can have a cover at the start; other files need just a little
                const tagged = head[0] === 0x49 || head[0] === 0x66;
                if (size >= (tagged ? TAG_BYTES : 65536)) break;
            }
            const tags = readTags(Buffer.concat(chunks));
            const name = parseFileName(fileName(response.headers));
            return {
                artist: tags.artist || name.artist,
                title: tags.title || name.title,
                genre: tags.genre || "",
                cover: tags.cover || ""
            };
        } catch (err) {
            if (abort.signal.aborted) throw new SourceError("The other site took too long to answer.", 504);
            throw err;
        } finally {
            clearTimeout(timer);
            abort.abort();
        }
    }

    // One request at a time per service, at the pace the service asks for
    function paced(gap) {
        let queue = Promise.resolve();
        return (url) => {
            const result = queue.then(async () => {
                const response = await fetch(url, {
                    headers: { "User-Agent": "monstercatVisualizer/1.0 (https://github.com/karst/monstercatVisualizer)", Accept: "application/json" },
                    signal: AbortSignal.timeout(8000)
                });
                return response.ok ? response.json() : null;
            });
            queue = result.catch(() => {}).then(() => new Promise((done) => setTimeout(done, gap)));
            return result;
        };
    }
    const musicBrainz = paced(1100);
    const coverArchive = paced(200);
    const itunes = paced(3200);
    const cache = new Map();

    const tagNames = (item) => [...(item?.tags || [])].sort((a, b) => b.count - a.count).filter((tag) => tag.count > 0).map((tag) => tag.name);

    async function searchMusicBrainz(song) {
        const quote = (text) => `"${text.replace(/["\\]/g, " ")}"`;
        const query = `recording:${quote(song.title)} AND artist:${quote(song.artist)}`;
        const data = await musicBrainz(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=5&query=${encodeURIComponent(query)}`);
        const found = { cover: "", genres: [], artistId: "" };
        for (const recording of data?.recordings || []) {
            const credits = recording["artist-credit"] || [];
            if (!sameSong(song, { artist: credits.map((credit) => credit.name).join(" "), title: recording.title })) continue;
            found.genres.push(...tagNames(recording));
            found.artistId = found.artistId || credits[0]?.artist?.id || "";
            for (const release of found.cover ? [] : (recording.releases || []).slice(0, 3)) {
                const art = await coverArchive(`https://coverartarchive.org/release/${release.id}`).catch(() => null);
                const front = (art?.images || []).find((item) => item.front);
                const url = front && (front.thumbnails?.["500"] || front.thumbnails?.large);
                if (url) {
                    found.cover = url.replace(/^http:/, "https:");
                    break;
                }
            }
        }
        return found;
    }

    async function artistGenres(id) {
        if (!/^[0-9a-f-]{36}$/.test(id)) return [];
        return tagNames(await musicBrainz(`https://musicbrainz.org/ws/2/artist/${id}?fmt=json&inc=tags`)).slice(0, 5);
    }

    async function searchItunes(song) {
        const data = await itunes(`https://itunes.apple.com/search?media=music&entity=song&limit=10&term=${encodeURIComponent(`${song.artist} ${song.title}`)}`);
        const match = (data?.results || []).find((item) => item.artworkUrl100 && sameSong(song, { artist: item.artistName, title: item.trackName }));
        if (!match) return null;
        return {
            cover: match.artworkUrl100.replace(/\/\d+x\d+[^/]*\.(jpg|png)$/, "/600x600bb.jpg"),
            genre: match.primaryGenreName || "",
            link: match.trackViewUrl || "" // Apple wants a store link next to its artwork
        };
    }

    /** Finds a cover and genre names (most fitting first) for a song on the web. */
    async function lookup(artist, title) {
        const song = { artist: String(artist || "").slice(0, 150).trim(), title: String(title || "").slice(0, 150).trim() };
        if (!song.artist || !song.title) return { cover: "", link: "", genres: [] };
        const key = `${simplify(song.artist)}|${simplify(song.title)}`;
        if (cache.has(key)) return cache.get(key);
        let failed = false;
        const attempt = (search) => search.catch(() => { failed = true; return null; });
        const first = await attempt(searchMusicBrainz(song)) || { cover: "", genres: [], artistId: "" };
        const second = first.cover && first.genres.length ? null : await attempt(searchItunes(song));
        const genres = [...first.genres, ...(second && second.genre ? [second.genre] : [])];
        // What the artist usually makes, when the song itself has no tags
        if (!first.genres.length && first.artistId) genres.push(...await attempt(artistGenres(first.artistId)) || []);
        const found = {
            cover: first.cover || (second ? second.cover : ""),
            link: !first.cover && second ? second.link : "",
            genres: [...new Set(genres)].slice(0, 12)
        };
        if (!failed) {
            cache.set(key, found);
            if (cache.size > 500) cache.delete(cache.keys().next().value);
        }
        return found;
    }

    const wiki = paced(500);
    /** Genre names from the music wikis, for browsers that cannot ask them directly. */
    async function wikiGenres(artist, title, additional) {
        const text = (value) => String(value || "").slice(0, 150).trim();
        const song = { artist: text(artist), title: text(title), additional: text(additional) };
        if (!song.artist || !song.title) return [];
        return searchWikis(song, async (url) => {
            const data = await wiki(url);
            if (!data) throw new SourceError("The wiki could not be reached.", 502);
            return data;
        });
    }

    return { stream, details, lookup, wikiGenres };
}

module.exports = { createSources, resolveLink, linkKey, parseFileName, readTags, sameSong, SourceError };
