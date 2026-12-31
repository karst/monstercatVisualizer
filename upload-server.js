const http = require("http");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSources, resolveLink, linkKey } = require("./sources");
const { createAuth, loadKey, visitorOf } = require("./auth");
const { createGenreIndex, songKey } = require("./genres");
const { withNewGenres } = require("./genre-picker");
const { cleanMarkers } = require("./genre-markers");
const { cleanSongs } = require("./mix-songs");
const { createUploads, MAX_PART } = require("./uploads");
const { createRooms } = require("./rooms");
const { createMusicAssistant } = require("./music-assistant");

const PORT = Number(process.env.PORT || 3001);
const VISUALIZER_DIR = process.env.VISUALIZER_DIR || "/app";
const UPLOAD_PASSWORD = process.env.UPLOAD_PASSWORD || "";
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || "";
const sources = createSources({ apiKey: GOOGLE_API_KEY });

const AUDIO_DIR = path.join(VISUALIZER_DIR, "audio");
const COVER_DIR = path.join(VISUALIZER_DIR, "cover");
const SETTINGS_PATH = path.join(VISUALIZER_DIR, "settings.js");

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(COVER_DIR, { recursive: true });
const serverKey = loadKey(path.join(VISUALIZER_DIR, ".admin-key"));
const auth = createAuth({ password: UPLOAD_PASSWORD, key: serverKey });
const genreIndex = createGenreIndex({ file: path.join(VISUALIZER_DIR, "genre-votes.json"), key: serverKey });

const uploads = createUploads({ dir: path.join(VISUALIZER_DIR, ".uploads") }); // on the same disk as the songs
const rooms = createRooms();
const musicAssistant = createMusicAssistant({ file: path.join(VISUALIZER_DIR, "music-assistant.json") });

function sanitizeSlug(input, fallback = "track") {
    const cleaned = String(input || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return cleaned || fallback;
}

function safeExt(filename, allowedExts, fallbackExt) {
    const ext = path.extname(String(filename || "")).toLowerCase();
    return allowedExts.includes(ext) ? ext : fallbackExt;
}

function resolveSafeLocalPath(relPath) {
    if (!relPath || typeof relPath !== "string") return null;
    const normalized = relPath.replace(/\\/g, "/");
    if (!normalized.startsWith("./audio/") && !normalized.startsWith("./cover/")) {
        return null;
    }
    const fullPath = path.resolve(VISUALIZER_DIR, normalized);
    const rootResolved = path.resolve(VISUALIZER_DIR);
    if (!fullPath.startsWith(rootResolved + path.sep)) {
        return null;
    }
    return fullPath;
}

function parseMultipart(bodyBuffer, contentType) {
    const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");
    if (!boundaryMatch) {
        throw new Error("Missing multipart boundary");
    }
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const boundaryBuf = Buffer.from(`--${boundary}`);
    const fields = {};
    const files = {};

    let start = bodyBuffer.indexOf(boundaryBuf);
    while (start !== -1) {
        start += boundaryBuf.length;
        if (bodyBuffer.slice(start, start + 2).equals(Buffer.from("--"))) {
            break;
        }
        if (bodyBuffer.slice(start, start + 2).equals(Buffer.from("\r\n"))) {
            start += 2;
        }

        const headerEnd = bodyBuffer.indexOf(Buffer.from("\r\n\r\n"), start);
        if (headerEnd === -1) break;

        const headerText = bodyBuffer.slice(start, headerEnd).toString("utf8");
        const dataStart = headerEnd + 4;
        const nextBoundary = bodyBuffer.indexOf(boundaryBuf, dataStart);
        if (nextBoundary === -1) break;

        let dataEnd = nextBoundary;
        if (bodyBuffer.slice(dataEnd - 2, dataEnd).equals(Buffer.from("\r\n"))) {
            dataEnd -= 2;
        }

        const dataBuf = bodyBuffer.slice(dataStart, dataEnd);
        const nameMatch = /name="([^"]+)"/i.exec(headerText);
        const filenameMatch = /filename="([^"]*)"/i.exec(headerText);

        if (nameMatch) {
            const fieldName = nameMatch[1];
            if (filenameMatch && filenameMatch[1]) {
                files[fieldName] = {
                    filename: filenameMatch[1],
                    data: dataBuf
                };
            } else {
                fields[fieldName] = dataBuf.toString("utf8");
            }
        }

        start = nextBoundary;
    }

    return { fields, files };
}

function readSettingsData() {
    const raw = fs.readFileSync(SETTINGS_PATH, "utf8");
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(
        `${raw}\nthis.__out = { settings: typeof settings !== "undefined" ? settings : null, songList: typeof songList !== "undefined" ? songList : [] };`,
        sandbox
    );
    return {
        raw,
        settings: sandbox.__out.settings || {},
        songList: Array.isArray(sandbox.__out.songList) ? sandbox.__out.songList : []
    };
}

function findSongListBounds(raw) {
    const markerIndex = raw.indexOf("let songList");
    if (markerIndex === -1) {
        throw new Error("Could not find 'let songList' in settings.js");
    }

    const arrayStart = raw.indexOf("[", markerIndex);
    if (arrayStart === -1) {
        throw new Error("Could not find opening '[' for songList in settings.js");
    }

    let depth = 0;
    let inString = null;
    let escaped = false;
    let inLineComment = false;
    let inBlockComment = false;
    let arrayEnd = -1;

    for (let i = arrayStart; i < raw.length; i++) {
        const ch = raw[i];
        const next = raw[i + 1];

        if (inLineComment) {
            if (ch === "\n") inLineComment = false;
            continue;
        }
        if (inBlockComment) {
            if (ch === "*" && next === "/") {
                inBlockComment = false;
                i++;
            }
            continue;
        }
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === inString) {
                inString = null;
            }
            continue;
        }

        if (ch === "/" && next === "/") {
            inLineComment = true;
            i++;
            continue;
        }
        if (ch === "/" && next === "*") {
            inBlockComment = true;
            i++;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
            inString = ch;
            continue;
        }
        if (ch === "[") {
            depth++;
        } else if (ch === "]") {
            depth--;
            if (depth === 0) {
                arrayEnd = i;
                break;
            }
        }
    }

    if (arrayEnd === -1) {
        throw new Error("Could not find closing ']' for songList in settings.js");
    }

    return { arrayStart, arrayEnd };
}

const parseColor = (value) => (/^#[0-9a-f]{6}$/i.test(String(value || "").trim()) ? String(value).trim().toUpperCase() : undefined);

/** "yes" or "no" from a form. Empty: nothing was chosen, so the length decides. */
const readMix = (value, before) => (value === "yes" ? true : value === "no" ? false : before);

function readSongs(value) {
    try { return cleanSongs(JSON.parse(value)); } catch (_) { return undefined; }
}

function formatSongBlock(entry) {
    const additionalLiteral = entry.Additional === false
        ? "false"
        : JSON.stringify(entry.Additional);

    const markers = cleanMarkers(entry.Markers);
    const songs = cleanSongs(entry.Songs);
    const rows = (list) => `[\n${list.map((item) => `            ${JSON.stringify(item)}`).join(",\n")}\n        ]`;
    const optional = [
        ...(entry.Color ? [`        Color: ${JSON.stringify(entry.Color)}`] : []),
        ...(entry.CoverLink ? [`        CoverLink: ${JSON.stringify(entry.CoverLink)}`] : []),
        ...(markers.length ? [`        Markers: ${rows(markers)}`] : []),
        ...(typeof entry.Mix === "boolean" ? [`        Mix: ${entry.Mix}`] : []),
        ...(songs.length ? [`        Songs: ${rows(songs)}`] : [])
    ];

    return [
        "    {",
        `        Artist: ${JSON.stringify(entry.Artist)},`,
        `        Title: ${JSON.stringify(entry.Title)},`,
        `        Additional: ${additionalLiteral},`,
        `        Audio: ${JSON.stringify(entry.Audio)},`,
        `        Cover: ${JSON.stringify(entry.Cover)},`,
        [`        Genre: ${JSON.stringify(entry.Genre)}`, ...optional].join(",\n"),
        "    },"
    ].join("\n");
}

function writeSongListToSettingsJs(raw, updatedSongs) {
    const { arrayStart, arrayEnd } = findSongListBounds(raw);
    const infoItem = { Info: "Do not remove this Object. Add your songs below this line." };

    const infoBlock = `    {\n        Info: ${JSON.stringify(infoItem.Info)}\n    },`;
    const songBlocks = updatedSongs.map((item) => formatSongBlock(item));
    const innerContent = `\n${infoBlock}\n    ///////////////////////////////////////////////////////////////////////\n${songBlocks.join("\n")}\n`;

    const updated = `${raw.slice(0, arrayStart + 1)}${innerContent}${raw.slice(arrayEnd)}`;
    const tmpPath = `${SETTINGS_PATH}.tmp`;
    fs.writeFileSync(tmpPath, updated, "utf8");
    fs.renameSync(tmpPath, SETTINGS_PATH);
}

function appendSongToSettingsJs(entry) {
    const { raw, songList } = readSettingsData();
    const songsOnly = songList.filter((item) => item && !item.Info && item.Title);
    songsOnly.push(entry);
    writeSongListToSettingsJs(raw, songsOnly);
}

function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(payload));
}

// Adds a song from a link to the shared list, or updates it when that file is already in there.
// Only the link is saved, not the song.
function addLink(body) {
    const text = (name) => String(body[name] || "").trim().slice(0, 300);
    const src = String(body.src || "").trim();
    const artist = text("artist");
    const title = text("title");
    if (!artist || !title) throw Object.assign(new Error("Artist and Title are required"), { status: 400 });
    const relayed = resolveLink(src) !== null;
    if (src.length > 2000 || (!relayed && !/^https:\/\/[^\s"'<>]+$/.test(src))) {
        throw Object.assign(new Error("This is not a valid link"), { status: 400 });
    }

    const { raw, songList } = readSettingsData();
    const songs = songList.filter((item) => item && !item.Info && item.Title);
    const key = linkKey(src);
    const existing = songs.find((item) => linkKey(item.Audio) === key);

    let cover = "";
    const wanted = String(body.cover || "");
    const embedded = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(wanted);
    if (embedded) {
        const name = `${sanitizeSlug(artist)}-${sanitizeSlug(title)}-${Date.now()}.${embedded[1] === "png" ? "png" : "jpg"}`;
        fs.writeFileSync(path.join(COVER_DIR, name), Buffer.from(embedded[2], "base64"));
        cover = `./cover/${name}`;
    } else if (wanted.length <= 2000 && /^https:\/\/[^\s"'<>\\]+$/.test(wanted)) {
        cover = wanted;
    }

    const keepCover = !cover && existing;
    const entry = {
        Artist: artist,
        Title: title,
        Additional: text("additional") || false,
        Audio: relayed ? `./api/stream?src=${encodeURIComponent(src)}` : src,
        Cover: cover || (existing && existing.Cover) || "./cover/mcat.png",
        Genre: text("genre") || "Default",
        Color: parseColor(body.color),
        CoverLink: keepCover ? existing.CoverLink : /^https:\/\/(music|itunes)\.apple\.com\/[^\s"'<>]+$/.test(String(body.coverLink || "")) ? body.coverLink : undefined,
        Markers: Array.isArray(body.markers) ? cleanMarkers(body.markers) : existing && existing.Markers,
        Mix: typeof body.mix === "boolean" ? body.mix : existing && existing.Mix,
        Songs: Array.isArray(body.songs) ? cleanSongs(body.songs) : existing && existing.Songs
    };
    if (existing) noteAdminEdit(existing, entry);
    if (!existing) {
        appendSongToSettingsJs(entry);
        return { track: entry, updated: false };
    }
    // Update it in its own place; any other rows with the same file are doubles
    writeSongListToSettingsJs(raw, songs
        .filter((item) => item === existing || linkKey(item.Audio) !== key)
        .map((item) => (item === existing ? entry : item)));
    return { track: entry, updated: true };
}

/** The admin sets the genre at the start of a song in the shared list, the markers where it switches, and the songs in a mix. */
async function handleMarkers(req, res) {
    if (req.method !== "POST") return sendJson(res, 405, { error: "Not allowed" });
    const from = req.headers["sec-fetch-site"];
    if (from && from !== "same-origin") return sendJson(res, 403, { error: "Not allowed" });
    if (!auth.isAdmin(req)) return sendJson(res, 401, { error: "Log in as admin first" });
    const body = await readJson(req, 4 * 1024 * 1024);
    const { raw, settings, songList } = readSettingsData();
    const songs = songList.filter((item) => item && !item.Info && item.Title);
    const key = linkKey(String(body.audio || ""));
    const existing = key && songs.find((item) => linkKey(item.Audio) === key);
    if (!existing) return sendJson(res, 404, { error: "This song is no longer in the list." });
    const genre = String(body.genre || "Default");
    if (!Object.hasOwn(withNewGenres(settings.genreColors || {}), genre)) return sendJson(res, 400, { error: "This genre does not exist" });
    const entry = { ...existing, Genre: genre, Color: parseColor(body.color), Markers: cleanMarkers(body.markers) };
    if (Array.isArray(body.songs)) entry.Songs = cleanSongs(body.songs);
    noteAdminEdit(existing, entry);
    writeSongListToSettingsJs(raw, songs.map((item) => (item === existing ? entry : item)));
    sendJson(res, 200, { genre, color: entry.Color || "", markers: entry.Markers, songs: entry.Songs || [] });
}

// ---- Genre index ----

/** When the admin changes the genre of a song, votes no longer change it. */
function noteAdminEdit(before, after) {
    genreIndex.rename(before, after);
    if ((before.Genre || "Default") !== after.Genre) genreIndex.decide(after, after.Genre);
}

/** Changes the genre of a song in the shared list. */
function setSharedGenre(song, genre, alsoCustom) {
    const { raw, songList } = readSettingsData();
    const key = songKey(song);
    let changed = false;
    const songs = songList.filter((item) => item && !item.Info && item.Title).map((item) => {
        if (songKey(item) !== key || (item.Color && !alsoCustom)) return item;
        changed = true;
        return { ...item, Genre: genre, Color: undefined };
    });
    if (changed) writeSongListToSettingsJs(raw, songs);
}

// GET: the guess and the votes for a song. POST: vote for a genre, or decide it as admin.
async function handleGenre(req, res, url) {
    const body = req.method === "POST" ? await readJson(req, 10000) : null;
    const field = (name) => String((body ? body[name] : url.searchParams.get(name)) || "").trim().slice(0, 300);
    const song = { Artist: field("artist"), Title: field("title"), Additional: field("additional") };
    if (!song.Title) return sendJson(res, 400, { error: "Which song?" });

    const { settings, songList } = readSettingsData();
    const list = songList.filter((item) => item && !item.Info && item.Title);
    const shared = list.find((item) => songKey(item) === songKey(song));
    const guess = genreIndex.guess(song, list);
    const visitor = visitorOf(req);
    const state = (current) => {
        const known = genreIndex.state(song, current, visitor);
        return { ...known, locked: known.locked || Boolean(shared && shared.Color) };
    };
    const current = shared ? shared.Genre || "Default" : guess.from === "song" ? guess.genre : "Default";
    if (req.method === "GET") return sendJson(res, 200, { guess, ...state(current) });
    if (req.method !== "POST") return sendJson(res, 405, { error: "Not allowed" });

    const from = req.headers["sec-fetch-site"];
    if (from && from !== "same-origin") return sendJson(res, 403, { error: "Not allowed" });
    const isAdmin = auth.isAdmin(req);
    if (body.unlock) {
        if (!isAdmin) return sendJson(res, 401, { error: "Log in as admin first" });
        genreIndex.unlock(song);
        return sendJson(res, 200, state(current));
    }
    const genre = field("genre");
    if (!Object.keys(withNewGenres((settings && settings.genreColors) || {})).includes(genre)) {
        return sendJson(res, 400, { error: "This genre does not exist" });
    }
    if (isAdmin) {
        genreIndex.decide(song, genre);
        setSharedGenre(song, genre, true);
        if (shared) shared.Color = undefined;
        return sendJson(res, 200, { ...state(genre), changed: true });
    }
    // A song with its own colour was made that way by the admin
    if (shared && shared.Color) return sendJson(res, 200, state(current));
    const won = genreIndex.vote(song, genre, shared ? current : (guess.from === "song" && guess.genre !== genre ? guess.genre : "Default"), visitor);
    if (won) setSharedGenre(song, won, false);
    return sendJson(res, 200, { ...state(won || current), changed: Boolean(won) });
}

function readJson(req, limit) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > limit) {
                reject(Object.assign(new Error("Too much data"), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) || {});
            } catch (_) {
                reject(Object.assign(new Error("Invalid data"), { status: 400 }));
            }
        });
        req.on("error", reject);
    });
}

// GET: am I logged in? POST: log in. DELETE: log out.
/** One piece of a large file: POST /api/upload-part?id=...&offset=..., with the bytes as the body. */
function receivePart(req, url) {
    return new Promise((resolve, reject) => {
        let password = "";
        try { password = decodeURIComponent(req.headers["x-upload-password"] || ""); } catch (_) { /* counts as wrong */ }
        const from = req.headers["sec-fetch-site"];
        const refused = from && from !== "same-origin" ? { error: "Not allowed", status: 403 }
            : !UPLOAD_PASSWORD ? { error: "UPLOAD_PASSWORD is not configured on the server", status: 500 } : auth.check(req, password);
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (!refused && size <= MAX_PART) chunks.push(chunk);
        });
        req.on("error", reject);
        req.on("end", () => {
            if (refused) return reject(Object.assign(new Error(refused.error), { status: refused.status }));
            if (size > MAX_PART) return reject(Object.assign(new Error("This piece is too large"), { status: 413 }));
            try { resolve(uploads.add(url.searchParams.get("id"), Number(url.searchParams.get("offset")), Buffer.concat(chunks))); } catch (err) { reject(err); }
        });
    });
}

async function handleAdmin(req, res) {
    if (req.method === "POST") {
        const body = await readJson(req, 10000);
        const refused = auth.checkPassword(req, body.password);
        if (refused) return sendJson(res, refused.status, { error: refused.error });
        res.setHeader("Set-Cookie", auth.loginCookie(req));
        return sendJson(res, 200, { admin: true });
    }
    if (req.method === "DELETE") {
        res.setHeader("Set-Cookie", auth.logoutCookie(req));
        return sendJson(res, 200, { admin: false });
    }
    if (req.method !== "GET") return sendJson(res, 405, { error: "Not allowed" });
    return sendJson(res, 200, { admin: auth.isAdmin(req) });
}

// Songs from links. Returns false when the request is for something else.
/** Playing from Music Assistant: is it allowed, is it set up, does it answer? */
async function handleMusic(req, res, url) {
    if (req.method === "GET") {
        const allowed = auth.mayPlayMusic(req);
        if (allowed && url.searchParams.has("check")) return sendJson(res, 200, { allowed, ...await musicAssistant.check() });
        return sendJson(res, 200, { allowed, address: allowed ? musicAssistant.address() : "" });
    }
    if (req.method !== "POST") return sendJson(res, 405, { error: "Not allowed" });
    const body = await readJson(req, 2000);
    if (body.pass) { // a TV, with the pass that the phone of the admin sent
        if (!auth.isMusicPass(body.pass)) return sendJson(res, 401, { error: "Ask for Music Assistant on your phone again." });
        res.setHeader("Set-Cookie", auth.musicCookie(req));
        return sendJson(res, 200, { allowed: true, address: musicAssistant.address() });
    }
    if (!auth.isAdmin(req)) return sendJson(res, 401, { error: "Log in as admin first" });
    return sendJson(res, 200, { allowed: true, ...await musicAssistant.save(body.address) });
}

async function handleLinks(req, res, url) {
    if (req.method === "GET" && url.pathname === "/api/stream") {
        await sources.stream(req, res, url.searchParams.get("src"));
    } else if (req.method === "GET" && url.pathname === "/api/details") {
        sendJson(res, 200, await sources.details(url.searchParams.get("src")));
    } else if (req.method === "GET" && url.pathname === "/api/lookup") {
        sendJson(res, 200, await sources.lookup(url.searchParams.get("artist"), url.searchParams.get("title")));
    } else if (req.method === "GET" && url.pathname === "/api/wiki") {
        sendJson(res, 200, { genres: await sources.wikiGenres(...["artist", "title", "additional"].map((name) => url.searchParams.get(name))) });
    } else if (req.method === "POST" && url.pathname === "/api/link") {
        const body = await readJson(req, 4 * 1024 * 1024);
        const refused = auth.check(req, body.password);
        if (refused) sendJson(res, refused.status, { error: refused.error });
        else sendJson(res, 200, addLink(body));
    } else if (url.pathname === "/api/genre") {
        await handleGenre(req, res, url);
    } else if (url.pathname === "/api/markers") {
        await handleMarkers(req, res);
    } else if (req.method === "POST" && url.pathname === "/api/room") {
        const from = req.headers["sec-fetch-site"];
        if (from && from !== "same-origin") return sendJson(res, 403, { error: "Not allowed" }) || true;
        const body = await readJson(req, 300000); // a song can bring its own small cover
        if (body.action === "send" && body.command && body.command.type === "music") {
            // The address is for the TV itself. Only the admin can also let it play through this server.
            const { value } = body.command;
            body.command.value = value ? { address: String(value.address || "").slice(0, 200), pass: auth.isAdmin(req) ? auth.musicPass() : "" } : null;
        }
        const answer = await rooms.handle(body, visitorOf(req), res); // "close" of the answer means the visitor has left
        if (!res.destroyed) sendJson(res, 200, answer);
    } else if (url.pathname === "/api/music") {
        await handleMusic(req, res, url);
    } else if (req.method === "GET" && url.pathname === "/api/music/cover") {
        if (!auth.mayPlayMusic(req)) throw Object.assign(new Error("Log in as admin first"), { status: 401 });
        await musicAssistant.cover(req, res, url.searchParams.get("src"));
    } else if (url.pathname === "/api/admin") {
        await handleAdmin(req, res);
    } else {
        return false;
    }
    return true;
}

const LINK_PATHS = ["/api/stream", "/api/details", "/api/lookup", "/api/wiki", "/api/link", "/api/admin", "/api/genre", "/api/markers", "/api/room", "/api/music", "/api/music/cover"];

const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (LINK_PATHS.includes(reqUrl.pathname)) {
        handleLinks(req, res, reqUrl).then((handled) => {
            if (!handled) sendJson(res, 405, { error: "Not allowed" });
        }).catch((err) => {
            if (res.headersSent || res.destroyed) return res.destroy();
            if (!err.status) console.error(err);
            sendJson(res, err.status || 502, { error: err.status ? err.message : "Could not reach the other site." });
        });
        return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/tracks") {
        try {
            const { settings, songList } = readSettingsData();
            const tracks = [];
            songList.forEach((item, index) => {
                if (index === 0 || !item || item.Info || !item.Title) return;
                tracks.push({
                    index,
                    Artist: item.Artist || "",
                    Title: item.Title || "",
                    Additional: item.Additional === false ? "" : String(item.Additional || ""),
                    Audio: item.Audio || "",
                    Cover: item.Cover || "./cover/mcat.png",
                    Genre: item.Genre || "Default",
                    Color: item.Color || "",
                    Mix: typeof item.Mix === "boolean" ? item.Mix : null
                });
            });

            const genreColors = (settings && settings.genreColors) || { Default: "#FFFFFF" };

            sendJson(res, 200, { tracks, genres: Object.keys(genreColors), genreColors });
        } catch (err) {
            sendJson(res, 500, { error: err.message || "Failed to load tracks" });
        }
        return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/edit") {
        if (!UPLOAD_PASSWORD) {
            sendJson(res, 500, { error: "UPLOAD_PASSWORD is not configured on the server" });
            return;
        }

        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => {
            try {
                const fullBody = Buffer.concat(chunks);
                const { fields, files } = parseMultipart(fullBody, req.headers["content-type"]);

                const refused = auth.check(req, fields.password);
                if (refused) {
                    sendJson(res, refused.status, { error: refused.error });
                    return;
                }

                const targetIndex = Number(fields.trackIndex);
                const action = String(fields.action || "save").trim();
                const { raw, songList } = readSettingsData();

                if (!Number.isInteger(targetIndex) || targetIndex < 1 || !songList[targetIndex] || songList[targetIndex].Info) {
                    sendJson(res, 400, { error: "Invalid track selected" });
                    return;
                }

                const currentTrack = songList[targetIndex];

                if (action === "delete") {
                    const deleteFiles = fields.deleteFiles === "true" || fields.deleteFiles === "on";
                    if (deleteFiles) {
                        const audioDisk = resolveSafeLocalPath(currentTrack.Audio);
                        if (audioDisk && fs.existsSync(audioDisk)) {
                            fs.unlinkSync(audioDisk);
                        }
                        const coverDisk = resolveSafeLocalPath(currentTrack.Cover);
                        if (coverDisk && path.basename(coverDisk) !== "mcat.png" && fs.existsSync(coverDisk)) {
                            fs.unlinkSync(coverDisk);
                        }
                    }

                    const remainingSongs = songList.filter((_, idx) => idx !== 0 && idx !== targetIndex && _ && !_.Info);
                    writeSongListToSettingsJs(raw, remainingSongs);

                    sendJson(res, 200, {
                        message: `Deleted "${currentTrack.Artist} - ${currentTrack.Title}" from settings.js`
                    });
                    return;
                }

                const artist = String(fields.artist || "").trim();
                const title = String(fields.title || "").trim();
                const additionalRaw = String(fields.additional || "").trim();
                const genre = String(fields.genre || "Default").trim() || "Default";

                if (!artist || !title) {
                    sendJson(res, 400, { error: "Artist and Title are required" });
                    return;
                }

                let coverRelPath = currentTrack.Cover || "./cover/mcat.png";
                const coverFile = files.coverFile;
                if (coverFile && coverFile.data && coverFile.data.length > 0) {
                    const baseSlug = `${sanitizeSlug(artist)}-${sanitizeSlug(title)}`;
                    const coverExt = safeExt(coverFile.filename, [".jpg", ".jpeg", ".png", ".webp"], ".jpg");
                    let coverFilename = `${baseSlug}${coverExt}`;
                    let coverDiskPath = path.join(COVER_DIR, coverFilename);

                    if (fs.existsSync(coverDiskPath)) {
                        coverFilename = `${baseSlug}-${Date.now()}${coverExt}`;
                        coverDiskPath = path.join(COVER_DIR, coverFilename);
                    }
                    fs.writeFileSync(coverDiskPath, coverFile.data);
                    coverRelPath = `./cover/${coverFilename}`;
                }

                const updatedEntry = {
                    Artist: artist,
                    Title: title,
                    Additional: additionalRaw ? additionalRaw : false,
                    Audio: currentTrack.Audio,
                    Cover: coverRelPath,
                    Genre: genre,
                    Color: parseColor(fields.color),
                    CoverLink: coverRelPath === currentTrack.Cover ? currentTrack.CoverLink : undefined,
                    Mix: readMix(fields.mix, currentTrack.Mix),
                    Markers: currentTrack.Markers, // these are changed in the visualizer itself
                    Songs: currentTrack.Songs
                };

                noteAdminEdit(currentTrack, updatedEntry);
                const nextSongs = [];
                songList.forEach((item, idx) => {
                    if (idx === 0 || !item || item.Info) return;
                    if (idx === targetIndex) {
                        nextSongs.push(updatedEntry);
                    } else {
                        nextSongs.push(item);
                    }
                });

                writeSongListToSettingsJs(raw, nextSongs);

                sendJson(res, 200, {
                    message: `Updated "${artist} - ${title}" in settings.js`,
                    track: updatedEntry
                });
            } catch (err) {
                sendJson(res, 500, { error: err.message || "Failed to edit track" });
            }
        });
        return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/upload-part") {
        receivePart(req, reqUrl).then((size) => sendJson(res, 200, { size })).catch((err) => {
            if (!err.status) console.error(err);
            sendJson(res, err.status || 500, { error: err.status ? err.message : "This piece could not be saved.", ...err.extra });
        });
        return;
    }

    if (req.method !== "POST" || reqUrl.pathname !== "/api/upload") {
        sendJson(res, 404, { error: "Not found" });
        return;
    }

    if (!UPLOAD_PASSWORD) {
        sendJson(res, 500, { error: "UPLOAD_PASSWORD is not configured on the server" });
        return;
    }

    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
        try {
            const fullBody = Buffer.concat(chunks);
            const { fields, files } = parseMultipart(fullBody, req.headers["content-type"]);

            const refused = auth.check(req, fields.password);
            if (refused) {
                sendJson(res, refused.status, { error: refused.error });
                return;
            }

            const artist = String(fields.artist || "").trim();
            const title = String(fields.title || "").trim();
            const additionalRaw = String(fields.additional || "").trim();
            const genre = String(fields.genre || "Default").trim() || "Default";
            // A large file is here already, in pieces: see receivePart()
            const uploaded = fields.uploadId ? { filename: fields.songFileName, size: Number(fields.songFileSize) } : null;
            const songFile = uploaded || files.songFile;
            const coverFile = files.coverFile;

            if (!artist || !title || !songFile || !(uploaded || (songFile.data && songFile.data.length))) {
                sendJson(res, 400, { error: "Artist, Title, and a song file are required" });
                return;
            }

            const baseSlug = `${sanitizeSlug(artist)}-${sanitizeSlug(title)}`;
            const audioExt = safeExt(songFile.filename, [".mp3", ".ogg", ".wav", ".flac", ".m4a"], ".mp3");
            let audioFilename = `${baseSlug}${audioExt}`;
            let audioDiskPath = path.join(AUDIO_DIR, audioFilename);

            if (fs.existsSync(audioDiskPath)) {
                audioFilename = `${baseSlug}-${Date.now()}${audioExt}`;
                audioDiskPath = path.join(AUDIO_DIR, audioFilename);
            }
            if (uploaded) uploads.finish(fields.uploadId, uploaded.size, audioDiskPath);
            else fs.writeFileSync(audioDiskPath, songFile.data);

            let coverRelPath = "./cover/mcat.png";
            if (coverFile && coverFile.data && coverFile.data.length > 0) {
                const coverExt = safeExt(coverFile.filename, [".jpg", ".jpeg", ".png", ".webp"], ".jpg");
                let coverFilename = `${baseSlug}${coverExt}`;
                let coverDiskPath = path.join(COVER_DIR, coverFilename);

                if (fs.existsSync(coverDiskPath)) {
                    coverFilename = `${baseSlug}-${Date.now()}${coverExt}`;
                    coverDiskPath = path.join(COVER_DIR, coverFilename);
                }
                fs.writeFileSync(coverDiskPath, coverFile.data);
                coverRelPath = `./cover/${coverFilename}`;
            }

            const entry = {
                Artist: artist,
                Title: title,
                Additional: additionalRaw ? additionalRaw : false,
                Audio: `./audio/${audioFilename}`,
                Cover: coverRelPath,
                Genre: genre,
                Color: parseColor(fields.color),
                Mix: readMix(fields.mix),
                Songs: readSongs(fields.songs)
            };

            appendSongToSettingsJs(entry);

            sendJson(res, 200, {
                message: `Added "${artist} - ${title}" to settings.js (${entry.Audio})`,
                track: entry
            });
        } catch (err) {
            sendJson(res, err.status || 500, { error: err.message || "Failed to process upload" });
        }
    });
});

server.on("upgrade", (req, socket, head) => {
    const origin = /^https?:\/\/(\[[^\]]+\]|[^:/]+)/.exec(req.headers.origin || "");
    const host = /^(\[[^\]]+\]|[^:]+)/.exec(req.headers.host || "");
    const sameSite = origin && host && origin[1].toLowerCase() === host[1].toLowerCase();
    if (req.url === "/api/music/stream" && sameSite && auth.mayPlayMusic(req)) return musicAssistant.connect(req, socket, head);
    socket.on("error", () => {});
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
});

server.listen(PORT, "127.0.0.1", () => {
    console.log(`Upload/Edit handler listening on http://127.0.0.1:${PORT}`);
});