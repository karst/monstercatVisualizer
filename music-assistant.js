// Passes the connection between the visualizer and Music Assistant (Sendspin) on.
// The site can be public while Music Assistant is inside your home, so only the admin, and a TV the admin chose, get through.
"use strict";
const fs = require("fs");
const http = require("http");
const net = require("net");

const PORT = 8927; // where Music Assistant listens for Sendspin players
const WEB_PORTS = [8095, 8097, 8123]; // Music Assistant and Home Assistant themselves: people copy these from their browser
const MAX_CONNECTIONS = 20;
const MAX_COVER = 15 * 1024 * 1024;
const TIMEOUT = 8000;
const PASSED_ON = ["sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions", "sec-websocket-protocol"];

const fail = (message, status) => Object.assign(new Error(message), { status });

/** Accepts "192.168.1.20", "192.168.1.20:8927" and addresses copied from the browser. */
function readAddress(text) {
    const typed = String(text || "").trim();
    let url;
    try {
        url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed.replace(/^[a-z]+/i, "http") : `http://${typed}`);
    } catch (_) { /* handled below */ }
    if (!typed || !url || url.username || !/^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)$/i.test(url.hostname)) {
        throw fail("Fill in the address of Music Assistant, like 192.168.1.20", 400);
    }
    const port = Number(url.port) || PORT;
    return { host: url.hostname.replace(/^\[|\]$/g, ""), port: WEB_PORTS.includes(port) ? PORT : port };
}

function createMusicAssistant({ file, timeout = TIMEOUT }) {
    const open = new Set();

    function address() {
        try {
            return readAddress(JSON.parse(fs.readFileSync(file, "utf8")).address);
        } catch (_) {
            return null; // not set up yet
        }
    }
    const label = ({ host, port }) => `${host.includes(":") ? `[${host}]` : host}${port === PORT ? "" : `:${port}`}`;

    function dial(target) {
        return new Promise((resolve, reject) => {
            const socket = net.connect(target);
            const stop = (reason) => {
                socket.destroy();
                reject(fail(`Your server cannot reach Music Assistant at ${target.host}, port ${target.port} (${reason}).`, 502));
            };
            const timer = setTimeout(() => stop("no answer"), timeout);
            socket.once("error", (err) => { clearTimeout(timer); stop(err.code === "ECONNREFUSED" ? "refused" : err.code === "ENOTFOUND" ? "unknown name, use the IP address" : err.code || "error"); });
            socket.once("connect", () => { clearTimeout(timer); socket.removeAllListeners("error"); resolve(socket); });
        });
    }

    /** Checks that something answers there. */
    async function check(target = address()) {
        if (!target) throw fail("Fill in the address of Music Assistant first.", 409);
        (await dial(target)).destroy();
        return { address: label(target) };
    }

    async function save(text) {
        const target = readAddress(text);
        await check(target);
        fs.writeFileSync(file, `${JSON.stringify({ address: label(target) }, null, 4)}\n`, { mode: 0o600 });
        return { address: label(target) };
    }

    /** Connects a WebSocket of the browser to the one of Music Assistant. */
    async function connect(req, socket, head) {
        const refuse = (text) => socket.end(`HTTP/1.1 ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
        socket.on("error", () => socket.destroy());
        const target = address();
        if (!target) return refuse("409 Conflict");
        if (open.size >= MAX_CONNECTIONS) return refuse("503 Service Unavailable");
        open.add(socket);
        socket.once("close", () => open.delete(socket));
        let other;
        try {
            other = await dial(target);
        } catch (_) {
            return refuse("502 Bad Gateway");
        }
        other.on("error", () => other.destroy());
        if (socket.destroyed) return other.destroy();
        const headers = PASSED_ON.filter((name) => req.headers[name]).map((name) => `${name}: ${req.headers[name]}`);
        const host = target.host.includes(":") ? `[${target.host}]` : target.host;
        // Cookies stay here: they are of this site
        other.write(["GET /sendspin HTTP/1.1", `Host: ${host}:${target.port}`, "Connection: Upgrade", "Upgrade: websocket", ...headers, "", ""].join("\r\n"));
        if (head.length) other.write(head);
        for (const side of [socket, other]) { side.setNoDelay(true); side.setTimeout(0); }
        socket.pipe(other).pipe(socket);
        socket.once("close", () => other.destroy());
        other.once("close", () => socket.destroy());
    }

    /** Covers are on Music Assistant too. Whatever address is asked for, only that computer is contacted. */
    function cover(req, res, src) {
        const target = address();
        let url;
        try { url = new URL(src); } catch (_) { /* handled below */ }
        if (!target || !url || url.protocol !== "http:" || !/\/imageproxy(\/|$)/.test(url.pathname)) throw fail("This cover cannot be shown.", 400);
        return new Promise((resolve, reject) => {
            const request = http.get({ host: target.host, port: Number(url.port) || 80, path: url.pathname + url.search, timeout }, (answer) => {
                const type = String(answer.headers["content-type"] || "").split(";")[0];
                if (answer.statusCode !== 200 || !/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) {
                    request.destroy();
                    return reject(fail("This cover cannot be shown.", 404));
                }
                res.writeHead(200, { "Content-Type": type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" });
                let size = 0;
                answer.on("data", (part) => { size += part.length; if (size > MAX_COVER) { request.destroy(); res.destroy(); } });
                answer.pipe(res);
                answer.once("close", resolve);
            });
            res.once("close", () => request.destroy());
            request.once("timeout", () => request.destroy());
            request.once("error", () => reject(fail("Music Assistant did not send this cover.", 502)));
        });
    }

    return { address: () => { const target = address(); return target ? label(target) : ""; }, check, save, connect, cover };
}

module.exports = { createMusicAssistant, readAddress };
