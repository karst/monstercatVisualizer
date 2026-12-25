// TV mode: passes commands from phones to a TV, and tells the phones what the TV is playing. Everything stays in memory.
// Both sides ask "anything new?" and get their answer when there is something, or after 25 seconds. That works through every proxy.
"use strict";
const crypto = require("crypto");

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I and O, they look like 1 and 0
const CODE_LENGTH = 5;
const WAIT = 25000;
const TV_GONE = 40000; // no question from the TV for this long: it is off
const KEEP = 15 * 60000; // after that the room is forgotten; the TV opens it again by itself
const PHONE_GONE = 12000;
const MAX_ROOMS = 500;
const MAX_WRONG = 20; // wrong codes per visitor in 15 minutes
const MAX_OPENED = 30; // new rooms per visitor per hour
const MAX_COMMANDS = 30;
const COMMANDS = ["play", "song", "link", "toggle", "next", "volume", "seek", "genre", "background", "music"];

const fail = (message, status) => Object.assign(new Error(message), { status });

function createRooms({ now = Date.now, wait = WAIT } = {}) {
    const rooms = new Map();
    let wrong = []; // { visitor, time }
    let opened = [];

    const newCode = () => Array.from({ length: CODE_LENGTH }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join("");
    const cleanCode = (code) => String(code || "").toUpperCase().replace(/[^A-Z]/g, "");

    function tidy() {
        for (const [code, room] of rooms) if (!room.tvWaiting && room.tvSeen < now() - KEEP) rooms.delete(code);
    }

    /** Resolves when wake() is called for this room, or when the time is up or the visitor leaves. */
    function pause(room, req, time = wait) {
        return new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                room.waiters.delete(done);
                req.removeListener("close", done);
                resolve();
            };
            const timer = setTimeout(done, time);
            room.waiters.add(done);
            req.once("close", done);
        });
    }
    const wake = (room) => [...room.waiters].forEach((done) => done());

    const phonesOf = (room) => [...room.phones.values()].filter((phone) => phone.waiting > 0 || phone.seen > now() - PHONE_GONE).length;
    const isOnline = (room) => room.tvWaiting > 0 || room.tvSeen > now() - TV_GONE;

    function tvRoom(body) {
        const room = rooms.get(cleanCode(body.code));
        if (!room || room.key !== body.key) throw fail("This TV has to connect again.", 404);
        room.tvSeen = now();
        return room;
    }

    function phoneRoom(body, visitor) {
        wrong = wrong.filter((item) => item.time > now() - 15 * 60000);
        if (wrong.filter((item) => item.visitor === visitor).length >= MAX_WRONG) throw fail("Too many wrong codes. Try again in 15 minutes.", 429);
        const room = rooms.get(cleanCode(body.code));
        if (!room) {
            wrong.push({ visitor, time: now() });
            throw fail("No TV with this code. Is the visualizer still open on the TV?", 404);
        }
        const id = String(body.id || "").slice(0, 40);
        if (!room.phones.has(id)) {
            if (room.phones.size >= 50) room.phones.delete(room.phones.keys().next().value);
            room.phones.set(id, { waiting: 0, seen: now() });
            wake(room); // the TV hides its code
        }
        const phone = room.phones.get(id);
        phone.seen = now();
        return { room, phone };
    }

    const actions = {
        /** A TV asks for a code. With its old code and key it gets the same room back, also after a restart of the server. */
        open(body, visitor) {
            tidy();
            const code = cleanCode(body.code);
            const known = rooms.get(code);
            const hasOld = code.length === CODE_LENGTH && /^[0-9a-f]{32}$/.test(body.key);
            if (known && hasOld && known.key === body.key) {
                known.tvSeen = now();
                return { code, key: known.key, after: known.lastId };
            }
            opened = opened.filter((item) => item.time > now() - 3600000);
            if (rooms.size >= MAX_ROOMS || opened.filter((item) => item.visitor === visitor).length >= MAX_OPENED) {
                throw fail("Too many TVs were connected. Try again later.", 429);
            }
            opened.push({ visitor, time: now() });
            let free = hasOld && !known ? code : newCode();
            while (rooms.has(free)) free = newCode();
            const key = hasOld && free === code ? body.key : crypto.randomBytes(16).toString("hex");
            rooms.set(free, { key, state: null, version: 0, commands: [], lastId: 0, phones: new Map(), waiters: new Set(), tvSeen: now(), tvWaiting: 0 });
            return { code: free, key, after: 0 };
        },

        /** The TV waits for commands, and hears how many phones are connected. */
        async wait(body, visitor, req) {
            const room = tvRoom(body);
            const fresh = () => room.commands.filter((item) => item.id > Number(body.after || 0));
            const news = () => fresh().length || phonesOf(room) !== Number(body.phones || 0);
            if (!news()) {
                room.tvWaiting++;
                await pause(room, req);
                room.tvWaiting--;
                room.tvSeen = now();
            }
            return { commands: fresh(), phones: phonesOf(room) };
        },

        /** The TV tells what it is doing. */
        state(body) {
            const room = tvRoom(body);
            if (JSON.stringify(body.state || null).length > 20000) throw fail("Too much data", 413);
            room.state = body.state || null;
            room.version++;
            wake(room);
            return {};
        },

        /** A phone waits for changes on the TV. */
        async watch(body, visitor, req) {
            const { room, phone } = phoneRoom(body, visitor);
            const until = now() + wait;
            phone.waiting++;
            const same = () => room.version === Number(body.after) && isOnline(room) === body.online;
            // Commands and other phones wake this one up too: then go on waiting
            while (same() && now() < until && !req.destroyed) await pause(room, req, until - now());
            phone.waiting--;
            phone.seen = now();
            if (!phone.waiting) setTimeout(() => wake(room), PHONE_GONE + 500).unref(); // the TV shows its code when the last phone left
            return { state: room.state, version: room.version, online: isOnline(room) };
        },

        /** A phone sends a command. */
        send(body, visitor) {
            const { room } = phoneRoom(body, visitor);
            const { type, value } = body.command || {};
            if (!COMMANDS.includes(type)) throw fail("Unknown command", 400);
            // Only the last position of a slider matters, and only the last song that was chosen
            const kind = (name) => (["play", "song", "link"].includes(name) ? "song" : name);
            if (["volume", "seek", "song"].includes(kind(type))) room.commands = room.commands.filter((item) => kind(item.type) !== kind(type));
            room.commands.push({ id: ++room.lastId, type, value });
            room.commands = room.commands.slice(-MAX_COMMANDS);
            wake(room);
            return { online: isOnline(room) };
        }
    };

    async function handle(body, visitor, req) {
        const action = Object.hasOwn(actions, body.action) && actions[body.action];
        if (!action) throw fail("Unknown action", 400);
        return action(body, visitor, req);
    }
    return { handle };
}

module.exports = { createRooms };
