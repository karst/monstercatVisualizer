const http = require("http");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const PORT = Number(process.env.PORT || 3001);
const VISUALIZER_DIR = process.env.VISUALIZER_DIR || "/app";
const UPLOAD_PASSWORD = process.env.UPLOAD_PASSWORD || "";

const AUDIO_DIR = path.join(VISUALIZER_DIR, "audio");
const COVER_DIR = path.join(VISUALIZER_DIR, "cover");
const SETTINGS_PATH = path.join(VISUALIZER_DIR, "settings.js");

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(COVER_DIR, { recursive: true });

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

function formatSongBlock(entry) {
    const additionalLiteral = entry.Additional === false
        ? "false"
        : JSON.stringify(entry.Additional);

    return [
        "    {",
        `        Artist: ${JSON.stringify(entry.Artist)},`,
        `        Title: ${JSON.stringify(entry.Title)},`,
        `        Additional: ${additionalLiteral},`,
        `        Audio: ${JSON.stringify(entry.Audio)},`,
        `        Cover: ${JSON.stringify(entry.Cover)},`,
        `        Genre: ${JSON.stringify(entry.Genre)}`,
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

const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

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
                    Genre: item.Genre || "Default"
                });
            });

            const genres = settings && settings.genreColors
                ? Object.keys(settings.genreColors)
                : ["Default"];

            sendJson(res, 200, { tracks, genres });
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

                if (fields.password !== UPLOAD_PASSWORD) {
                    sendJson(res, 401, { error: "Invalid password" });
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
                    Genre: genre
                };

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

            if (fields.password !== UPLOAD_PASSWORD) {
                sendJson(res, 401, { error: "Invalid password" });
                return;
            }

            const artist = String(fields.artist || "").trim();
            const title = String(fields.title || "").trim();
            const additionalRaw = String(fields.additional || "").trim();
            const genre = String(fields.genre || "Default").trim() || "Default";
            const songFile = files.songFile;
            const coverFile = files.coverFile;

            if (!artist || !title || !songFile || !songFile.data || songFile.data.length === 0) {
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
            fs.writeFileSync(audioDiskPath, songFile.data);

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
                Genre: genre
            };

            appendSongToSettingsJs(entry);

            sendJson(res, 200, {
                message: `Added "${artist} - ${title}" to settings.js (${entry.Audio})`,
                track: entry
            });
        } catch (err) {
            sendJson(res, 500, { error: err.message || "Failed to process upload" });
        }
    });
});

server.listen(PORT, "127.0.0.1", () => {
    console.log(`Upload/Edit handler listening on http://127.0.0.1:${PORT}`);
});