// Run with: node --test test/soda.test.js
const test = require("node:test");
const assert = require("node:assert");
const { createScene, bassLevel, gradientAt, HALF_H } = require("../soda.js");

const bandsWith = (level, at = 5) => { const bands = new Float64Array(128); bands[at] = level; return bands; };

test("only the lowest bands count as bass", () => {
    assert.strictEqual(bassLevel(bandsWith(0)), 0);
    assert.strictEqual(bassLevel(bandsWith(1)), 1);
    assert.ok(Math.abs(bassLevel(bandsWith(0.4)) - (0.4 * 1.8 - 0.15) / 0.85) < 1e-9);
    assert.strictEqual(bassLevel(bandsWith(1, 9)), 0);
});

test("the bass moves everything the same at 30, 60 and 144 frames per second", () => {
    const run = (fps) => {
        const scene = createScene();
        for (let i = 0; i < fps * 2; i++) scene.update(1 / fps, bandsWith(0.5));
        return scene;
    };
    const [a, b, c] = [30, 60, 144].map(run);
    assert.ok(Math.abs(a.bass - b.bass) < 1e-3 && Math.abs(c.bass - b.bass) < 1e-3);
    assert.ok(Math.abs(a.clock - b.clock) / b.clock < 0.03 && Math.abs(c.clock - b.clock) / b.clock < 0.03);
});

test("particles rise and stay near the screen", () => {
    const scene = createScene();
    for (let i = 0; i < 6000; i++) scene.update(1 / 60, bandsWith(1));
    for (const p of scene.particles) {
        assert.ok(p.dy > 0);
        assert.ok(p.y > -HALF_H * 1.2 && p.y < HALF_H * 1.1);
    }
});

test("the gradient starts at the background colour and ends in the song's colour", () => {
    assert.deepStrictEqual(gradientAt(0.2, [1, 0, 0], 0, []), [0.047, 0.047, 0.047]);
    const [r, g, b] = gradientAt(1, [1, 0, 0], 0, []);
    assert.ok(r > 0.75 && g < 0.2 && b < 0.2);
});
