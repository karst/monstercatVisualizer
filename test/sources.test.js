// Run with: node --test test/sources.test.js
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const { createSources, resolveLink, linkKey, parseFileName, readTags, sameSong } = require("../sources.js");

const DRIVE = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=drive_link";

test("only share links of known sites are resolved", () => {
    assert.match(resolveLink(DRIVE), /^https:\/\/drive\.usercontent\.google\.com\/download\?id=1AbC/);
    assert.match(resolveLink("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345"), /id=1AbC/);
    assert.match(resolveLink("https://www.dropbox.com/scl/fi/abc/song.mp3?rlkey=x&dl=0"), /rlkey=x&dl=1/);
    for (const bad of ["http://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "https://drive.google.com.evil.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345",
        "https://127.0.0.1/", "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "file:///etc/passwd", "nonsense", null]) {
        assert.strictEqual(resolveLink(bad), null, String(bad));
    }
});

test("the same file is recognised in different links", () => {
    const key = linkKey(DRIVE);
    assert.strictEqual(linkKey(DRIVE.replace("drive_link", "sharing")), key);
    assert.strictEqual(linkKey(`./api/stream?src=${encodeURIComponent(DRIVE)}`), key);
    assert.notStrictEqual(linkKey(DRIVE.replace("1AbC", "2AbC")), key);
    assert.strictEqual(linkKey("./audio/song.mp3"), "./audio/song.mp3");
});

test("file names become artist and title", () => {
    assert.deepStrictEqual(parseFileName("Welcome To The Darkness Hardcore Flip-1.wav"), { artist: "", title: "Welcome To The Darkness Hardcore Flip" });
    assert.deepStrictEqual(parseFileName("Stonebank - Moving On (feat. EMEL) (1).mp3"), { artist: "Stonebank", title: "Moving On (feat. EMEL)" });
});

test("covers are only taken from the same song", () => {
    assert.ok(sameSong({ artist: "Stonebank", title: "Moving On (feat. EMEL)" }, { artist: "Stonebank & EMEL", title: "Moving On" }));
    assert.ok(!sameSong({ artist: "Stonebank", title: "Moving On" }, { artist: "Stonebank", title: "The Pressure" }));
    assert.ok(!sameSong({ artist: "Stonebank", title: "Moving On" }, { artist: "Somebody Else", title: "Moving On" }));
});

function id3(frames) {
    const body = Buffer.concat(frames.map(([id, data]) => {
        const head = Buffer.alloc(10);
        head.write(id, 0, "latin1");
        head.writeUInt32BE(data.length, 4);
        return Buffer.concat([head, data]);
    }));
    const n = body.length + 10;
    return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]), body, Buffer.alloc(10)]);
}

test("tags and cover are read from an MP3", () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 7)]);
    const tags = readTags(id3([
        ["TPE1", Buffer.from("\x03Mätt", "utf8")],
        ["TIT2", Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from("Titel", "utf16le")])],
        ["APIC", Buffer.concat([Buffer.from("\0image/jpeg\0\x03\0", "latin1"), jpeg])]
    ]));
    assert.strictEqual(tags.artist, "Mätt");
    assert.strictEqual(tags.title, "Titel");
    assert.strictEqual(tags.cover, `data:image/jpeg;base64,${jpeg.toString("base64")}`);
    assert.deepStrictEqual(readTags(Buffer.from("ID3\x03garbage")), {});
});

// A server that streams through a pretend Google Drive
async function withDrive(answer, run) {
    const asked = [];
    const sources = createSources({ fetch: async (url, options) => { asked.push({ url, range: options.headers.Range }); return answer(url, options); } });
    const server = http.createServer((req, res) => {
        sources.stream(req, res, new URL(req.url, "http://x").searchParams.get("src")).catch((err) => { res.writeHead(err.status || 500); res.end(err.message); });
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    try {
        await run(`http://127.0.0.1:${server.address().port}/?src=${encodeURIComponent(DRIVE)}`, asked, sources);
    } finally {
        server.closeAllConnections();
        server.close();
    }
}

const song = Buffer.alloc(100000, 5);
const wav = { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="Artist - Song.wav"', "accept-ranges": "bytes" };

test("audio is passed through, also in parts", async () => {
    await withDrive((url, { headers }) => headers.Range
        ? new Response(song.subarray(10, 20), { status: 206, headers: { ...wav, "content-range": "bytes 10-19/100000", "content-length": "10" } })
        : new Response(song, { headers: { ...wav, "content-length": "100000" } }),
    async (address, asked) => {
        const whole = await fetch(address);
        assert.strictEqual(whole.headers.get("content-type"), "audio/wav");
        assert.strictEqual((await whole.arrayBuffer()).byteLength, 100000);
        const part = await fetch(address, { headers: { Range: "bytes=10-19" } });
        assert.strictEqual(part.status, 206);
        assert.strictEqual(part.headers.get("content-range"), "bytes 10-19/100000");
        assert.strictEqual(asked[1].range, "bytes=10-19");
    });
});

test("web pages and redirects to other sites are refused", async () => {
    await withDrive(() => new Response("<html>", { headers: { "content-type": "text/html" } }), async (address) => {
        const answer = await fetch(address);
        assert.strictEqual(answer.status, 502);
        assert.match(await answer.text(), /Anyone with the link/);
    });
    await withDrive(() => new Response(null, { status: 302, headers: { location: "https://169.254.169.254/" } }), async (address, asked) => {
        assert.strictEqual((await fetch(address)).status, 502);
        assert.strictEqual(asked.length, 1);
    });
});

test("details fall back to the file name", async () => {
    await withDrive(() => new Response(song, { headers: wav }), async (address, asked, sources) => {
        assert.deepStrictEqual(await sources.details(DRIVE), { artist: "Artist", title: "Song", genre: "", cover: "" });
    });
});

test("a cover is looked up, and iTunes covers come with a link", async () => {
    const json = (data) => new Response(JSON.stringify(data));
    const sources = createSources({ fetch: async (url) => url.includes("itunes") ? json({ results: [
        { artistName: "Wrong", trackName: "Moving On", artworkUrl100: "https://is1-ssl.mzstatic.com/a/100x100bb.jpg" },
        { artistName: "Stonebank", trackName: "Moving On (feat. EMEL)", artworkUrl100: "https://is1-ssl.mzstatic.com/b/100x100bb.jpg", primaryGenreName: "Electronic", trackViewUrl: "https://music.apple.com/x" }
    ] }) : json({ recordings: [] }) });
    assert.deepStrictEqual(await sources.lookup("Stonebank", "Moving On"), { cover: "https://is1-ssl.mzstatic.com/b/600x600bb.jpg", link: "https://music.apple.com/x", genres: ["Electronic"] });
});

test("genres are kept without a cover, and the artist's tags fill in", async () => {
    const json = (data) => new Response(JSON.stringify(data));
    const id = "12345678-1234-1234-1234-123456789012";
    const lookup = (tags) => createSources({ fetch: async (url) => {
        if (url.includes("/artist/")) return json({ tags: [{ name: "electronic", count: 1 }, { name: "uk hardcore", count: 4 }] });
        if (url.includes("itunes")) return json({ results: [] });
        return json({ recordings: [{ title: "Moving On", "artist-credit": [{ name: "Stonebank", artist: { id } }], tags }] });
    } }).lookup("Stonebank", "Moving On");
    assert.deepStrictEqual(await lookup([{ name: "dubstep", count: 2 }]), { cover: "", link: "", genres: ["dubstep"] });
    assert.deepStrictEqual((await lookup([])).genres, ["uk hardcore", "electronic"]);
});
