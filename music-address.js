// Reads the address of a Music Assistant server the way people type it. Used in the browser and on the server.
(function (root) {
    "use strict";
    const PORT = 8927; // where Music Assistant listens for Sendspin players
    const WEB_PORTS = [8095, 8097, 8123]; // Music Assistant and Home Assistant themselves: people copy these from their browser

    /** Accepts "192.168.1.20", "192.168.1.20:8927" and addresses copied from the browser. */
    function readAddress(text) {
        const typed = String(text || "").trim();
        let url;
        try {
            url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed.replace(/^[a-z]+/i, "http") : `http://${typed}`);
        } catch (_) { /* handled below */ }
        if (!typed || !url || url.username || !/^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)$/i.test(url.hostname)) {
            throw Object.assign(new Error("Fill in the IP address of Music Assistant, like 192.168.1.20"), { status: 400 });
        }
        const port = Number(url.port) || PORT;
        return { host: url.hostname.replace(/^\[|\]$/g, ""), port: WEB_PORTS.includes(port) ? PORT : port };
    }

    const hostOf = ({ host }) => (host.includes(":") ? `[${host}]` : host);
    const labelOf = (target) => hostOf(target) + (target.port === PORT ? "" : `:${target.port}`);
    const socketOf = (target) => `ws://${hostOf(target)}:${target.port}/sendspin`;

    /** An address inside someone's home. Browsers let a secure site connect to these only, and not to names like "homeassistant". */
    function isHome({ host }) {
        const parts = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
        if (parts) {
            const [a, b] = parts.slice(1).map(Number);
            return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
        }
        if (host.includes(":")) return host === "::1" || /^(f[cd]|fe[89ab])/i.test(host);
        return host.toLowerCase() === "localhost" || /\.local$/i.test(host);
    }

    const api = { PORT, readAddress, hostOf, labelOf, socketOf, isHome };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.musicAddress = api;
})(typeof window !== "undefined" ? window : globalThis);
