// Run with: node --test test/uploads.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createUploads } = require("../uploads.js");

const id = "0123456789abcdef0123456789abcdef";
const setup = (extra) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "uploads-"));
    return { root, dir: path.join(root, "parts"), ...{ uploads: createUploads({ dir: path.join(root, "parts"), maxFile: 10, ...extra }) } };
};

test("pieces become one file, and a repeated piece is not added twice", () => {
    const { root, uploads } = setup();
    assert.strictEqual(uploads.add(id, 0, Buffer.from("abc")), 3);
    assert.throws(() => uploads.add(id, 0, Buffer.from("abc")), (err) => err.status === 409 && err.extra.size === 3);
    uploads.add(id, 3, Buffer.from("de"));
    assert.throws(() => uploads.finish(id, 6, path.join(root, "out")), /not complete/);
    uploads.finish(id, 5, path.join(root, "out"));
    assert.strictEqual(fs.readFileSync(path.join(root, "out"), "utf8"), "abcde");
});

test("too large files, odd names and old leftovers are refused or removed", () => {
    const { root, dir, uploads } = setup();
    uploads.add(id, 0, Buffer.from("12345678"));
    assert.throws(() => uploads.add(id, 8, Buffer.from("abc")), (err) => err.status === 413);
    assert.strictEqual(fs.existsSync(path.join(dir, id)), false);
    for (const wrong of ["../settings.js", "", "x".repeat(32), null]) assert.throws(() => uploads.add(wrong, 0, Buffer.from("a")), (err) => err.status === 400);
    uploads.add(id, 0, Buffer.from("a"));
    const later = createUploads({ dir, now: () => Date.now() + 25 * 3600 * 1000 });
    later.add("f".repeat(32), 0, Buffer.from("b"));
    assert.deepStrictEqual(fs.readdirSync(dir), ["f".repeat(32)]);
    fs.rmSync(root, { recursive: true });
});
