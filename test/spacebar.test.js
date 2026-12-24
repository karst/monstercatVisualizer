// Run with: node --test test/spacebar.test.js
const test = require("node:test");
const assert = require("node:assert");
const SpaceBar = require("../spacebar.js");

const sine = (hz, rate, seconds, amp = 0.5) =>
    Float32Array.from({ length: rate * seconds }, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / rate));

function play(audio, rate, fps) {
    const bar = SpaceBar.createSpaceBar(rate);
    let levels;
    for (let end = bar.fftSize; end <= audio.length; end += rate / fps) {
        levels = bar.update(audio.subarray(Math.round(end) - bar.fftSize, Math.round(end)), 1 / fps);
    }
    return Array.from(levels);
}

test("silence leaves every bar on the floor", () => {
    assert.ok(play(new Float32Array(44100), 44100, 60).every((v) => v === 0));
});

test("tones peak at the plugin's own frequencies", () => {
    for (const [hz, point] of [[214, 11], [981, 18], [4496, 25]]) {
        const levels = play(sine(hz, 44100, 1, 0.1), 44100, 60);
        const peak = levels.indexOf(Math.max(...levels));
        assert.ok(Math.abs(peak - point) <= 1, `${hz} Hz peaked at point ${peak}, expected ${point}`);
    }
});

test("refresh rate and sample rate do not change the result", () => {
    const reference = play(sine(981, 44100, 2, 0.05), 44100, 60);
    for (const [rate, fps] of [[44100, 30], [44100, 144], [48000, 60], [96000, 60]]) {
        play(sine(981, rate, 2, 0.05), rate, fps).forEach((v, x) =>
            assert.ok(Math.abs(v - reference[x]) < 0.04, `${rate} Hz, ${fps} fps, point ${x}: ${v} vs ${reference[x]}`));
    }
});

test("a full bar is as tall as in the FL render", () => {
    assert.ok(Math.abs(SpaceBar.barLength(1) - 379) < 1);
});

test("setGain makes a quiet song look like a loud one", () => {
    const levels = (amp, gain) => {
        const bar = SpaceBar.createSpaceBar(44100);
        bar.setGain(gain);
        const audio = sine(981, 44100, 1, amp);
        let out;
        for (let end = bar.fftSize; end <= audio.length; end += 735) out = bar.update(audio.subarray(end - bar.fftSize, end), 1 / 60);
        return Array.from(out);
    };
    const loud = levels(0.1, 0);
    levels(0.05, 20 * Math.log10(2)).forEach((v, x) => assert.ok(Math.abs(v - loud[x]) < 1e-3));
});
