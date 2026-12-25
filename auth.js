// Admin login: one password, a signed cookie, and a limit on wrong guesses.
const crypto = require("crypto");
const fs = require("fs");

const COOKIE = "mcat_admin";
const MUSIC_COOKIE = "mcat_music"; // for a TV that may play from Music Assistant, and nothing else
const PASS_TIME = 10 * 60 * 1000;
const DAYS = 30;
const WINDOW = 15 * 60 * 1000;
const MAX_PER_VISITOR = 5; // wrong passwords in 15 minutes
const MAX_TOTAL = 50; // from everyone together, for guesses that come from many addresses

/** The key that signs the cookie. Kept in a file, so an update does not log you out. */
function loadKey(file) {
    try {
        const saved = fs.readFileSync(file, "utf8").trim();
        if (/^[0-9a-f]{64}$/.test(saved)) return saved;
    } catch (_) { /* first start */ }
    const key = crypto.randomBytes(32).toString("hex");
    try {
        fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
    } catch (err) {
        console.warn(`Could not save ${file}, logins end at the next restart: ${err.message}`);
    }
    return key;
}

const isPrivate = (ip) => /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i.test(ip);

/** The address of a visitor. Proxies add theirs at the end, so the last public one is the most reliable. */
function visitorOf(req) {
    const list = String(req.headers["x-forwarded-for"] || "").split(",").map((ip) => ip.trim().replace(/^::ffff:/i, "")).filter(Boolean);
    const ip = String(req.headers["cf-connecting-ip"] || "").trim() || list.filter((item) => !isPrivate(item)).pop() || list[0] || "";
    return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip; // one home has many IPv6 addresses
}

function createAuth({ password, key, now = Date.now }) {
    const hash = (text) => crypto.createHash("sha256").update(String(text)).digest();
    // The password is part of the signature: a new password ends all logins
    const sign = (text) => crypto.createHmac("sha256", key).update(`${hash(password).toString("hex")}.${text}`).digest("hex");
    let wrong = []; // { visitor, time }

    /** "purpose" keeps one kind of permission from being used as another. */
    function isSigned(text, purpose) {
        const match = /^(\d+)\.([0-9a-f]{64})$/.exec(String(text || ""));
        if (!password || !match || Number(match[1]) < now()) return false;
        return crypto.timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(sign(purpose + match[1]), "hex"));
    }
    function hasCookie(req, name, purpose) {
        const from = req.headers["sec-fetch-site"];
        if (from && from !== "same-origin") return false; // another website may not use your login
        const match = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(req.headers.cookie || "");
        return Boolean(match) && isSigned(match[1], purpose);
    }
    const isAdmin = (req) => hasCookie(req, COOKIE, "");
    const mayPlayMusic = (req) => isAdmin(req) || hasCookie(req, MUSIC_COOKIE, "music.");

    /** Returns null when the password is right, otherwise { status, error }. */
    function checkPassword(req, given) {
        if (!password) return { status: 500, error: "UPLOAD_PASSWORD is not configured on the server" };
        wrong = wrong.filter((item) => item.time > now() - WINDOW);
        const visitor = visitorOf(req);
        if (wrong.length >= MAX_TOTAL || wrong.filter((item) => item.visitor === visitor).length >= MAX_PER_VISITOR) {
            return { status: 429, error: "Too many wrong passwords. Try again in 15 minutes." };
        }
        if (crypto.timingSafeEqual(hash(given || ""), hash(password))) return null;
        if (given) wrong.push({ visitor, time: now() });
        return { status: 401, error: given ? "Invalid password" : "Log in as admin first" };
    }

    /** For everything that changes the shared list: logged in, or the password sent along. */
    const check = (req, given) => (isAdmin(req) ? null : checkPassword(req, given));

    function cookie(req, name, path, value, seconds) {
        const secure = /^https:/.test(req.headers.origin || "") ? "; Secure" : "";
        return `${name}=${value}; Path=${path}; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure}`;
    }
    function signed(purpose, time) {
        const until = String(now() + time);
        return `${until}.${sign(purpose + until)}`;
    }
    const loginCookie = (req) => cookie(req, COOKIE, "/api", signed("", DAYS * 86400000), DAYS * 86400);
    const logoutCookie = (req) => cookie(req, COOKIE, "/api", "", 0);

    /** The admin hands a TV a pass. It works for a few minutes, and the TV swaps it for a cookie. */
    const musicPass = () => signed("pass.", PASS_TIME);
    const isMusicPass = (text) => isSigned(text, "pass.");
    const musicCookie = (req) => cookie(req, MUSIC_COOKIE, "/api/music", signed("music.", DAYS * 86400000), DAYS * 86400);

    return { isAdmin, mayPlayMusic, checkPassword, check, loginCookie, logoutCookie, musicPass, isMusicPass, musicCookie };
}

module.exports = { createAuth, loadKey, visitorOf };
