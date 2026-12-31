// Large files arrive in pieces: that works behind a proxy with a limit per request, and after a lost connection only the
// last piece has to be sent again. The pieces are put together in a folder that is not public.
const fs = require("fs");
const path = require("path");

const MAX_PART = 16 * 1024 * 1024;
const MAX_FILE = 1024 * 1024 * 1024;
const KEEP_MS = 24 * 60 * 60 * 1000;

const fail = (message, status, extra = {}) => Object.assign(new Error(message), { status, extra });

function createUploads({ dir, maxFile = MAX_FILE, now = Date.now }) {
    function fileOf(id) {
        if (!/^[0-9a-f]{32}$/.test(String(id || ""))) throw fail("This upload does not exist", 400);
        return path.join(dir, id);
    }
    const sizeOf = (file) => (fs.existsSync(file) ? fs.statSync(file).size : 0);

    /** Removes uploads that were never finished. */
    function tidy() {
        if (!fs.existsSync(dir)) return;
        for (const name of fs.readdirSync(dir)) {
            const file = path.join(dir, name);
            if (now() - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true });
        }
    }

    /** Adds a piece. When it does not fit behind what is there, the error tells how much has arrived. */
    function add(id, offset, data) {
        const file = fileOf(id);
        const size = sizeOf(file);
        if (offset !== size) throw fail("This piece does not follow the previous one", 409, { size });
        if (!data.length) throw fail("This piece is empty", 400);
        if (size + data.length > maxFile) {
            fs.rmSync(file, { force: true });
            throw fail(`A song can be ${Math.round(maxFile / 1024 / 1024)} MB at most`, 413);
        }
        if (!size) {
            tidy();
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.appendFileSync(file, data);
        return size + data.length;
    }

    /** Moves the finished file to its place. */
    function finish(id, size, target) {
        const file = fileOf(id);
        if (!size || sizeOf(file) !== size) throw fail("The upload is not complete. Try it again.", 400);
        fs.renameSync(file, target);
    }

    return { add, finish };
}

module.exports = { createUploads, MAX_PART };
