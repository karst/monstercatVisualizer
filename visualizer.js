// The drawing engine: one canvas and one loop for the bars and the particle field,
// plus the audio graph behind it. The bar maths lives in spacebar.js.

const audioEl = document.getElementById("audio");
const stage = document.getElementById("stage");

// ---- Audio ----

// The bars need some time to react: the analysis window, the smoothing and the screen itself.
// The audible sound is held back by this much, so that bars and beat land together.
const SYNC_SECONDS = 0.1;
// The browser hands over audio in blocks. Staying this far behind the newest block keeps the movement even.
const BLOCK_MARGIN = 0.025;

const player = (() => {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new Ctor({ latencyHint: "interactive" });
    const source = audioCtx.createMediaElementSource(audioEl);
    const volume = audioCtx.createGain();
    const soundDelay = audioCtx.createDelay(1);
    const barsDelay = audioCtx.createDelay(1);
    const tap = audioCtx.createAnalyser();
    const spaceBar = SpaceBar.createSpaceBar(audioCtx.sampleRate);
    tap.fftSize = spaceBar.fftSize * 2; // extra history, to look back past the newest block

    source.connect(volume).connect(soundDelay).connect(audioCtx.destination);
    source.connect(barsDelay).connect(tap);
    let live = null; // the sound of a shared tab, see tab-share.js

    // Speakers and Bluetooth add their own delay. If that is more than the bars need, hold back the bars instead.
    function sync() {
        const device = audioCtx.outputLatency || audioCtx.baseLatency || 0;
        const hold = SYNC_SECONDS - device;
        if (Math.abs(soundDelay.delayTime.value - barsDelay.delayTime.value - hold) < 0.015) return;
        soundDelay.delayTime.value = Math.min(1, Math.max(0, hold));
        barsDelay.delayTime.value = Math.min(1, Math.max(0, -hold));
    }
    sync();
    audioEl.addEventListener("play", () => {
        audioCtx.resume().catch(() => {});
        setTimeout(sync, 300); // the real device delay is only known once sound is running
    });

    // Browsers can leave the audio engine suspended after a page load, which would freeze sound and bars
    const wake = () => {
        if ((live || !audioEl.paused) && audioCtx.state !== "running") audioCtx.resume().catch(() => {});
    };
    setInterval(wake, 1000);
    document.addEventListener("pointerdown", wake);
    document.addEventListener("keydown", wake);

    return {
        audioCtx, tap, spaceBar,
        get live() { return live !== null; },
        /** audible: play it here as well. Otherwise it only moves the bars. */
        connectStream(stream, audible) {
            if (live) live.disconnect();
            live = audioCtx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
            if (audible) live.connect(volume);
            live.connect(audible ? barsDelay : tap); // sound we cannot hold back needs the bars as early as possible
            audioCtx.resume().catch(() => {});
            setTimeout(sync, 300);
            startLiveLevel();
        },
        /** Sound that is made here (music-player.js): played like a normal song. */
        connectNode(node) {
            if (live) live.disconnect();
            live = node;
            live.connect(volume);
            live.connect(barsDelay);
            audioCtx.resume().catch(() => {});
            setTimeout(sync, 300);
            startLiveLevel();
        },
        /** How long the sound is held back for the bars, in seconds. */
        get soundDelay() { return soundDelay.delayTime.value; },
        disconnectStream() {
            if (live) live.disconnect();
            live = null;
        },
        samples: new Float32Array(tap.fftSize),
        get volume() { return volume.gain.value; },
        set volume(v) { volume.gain.value = v; }
    };
})();
window.player = player;

// ---- Song level ----

// SpaceBar only fills its bars when a song is as loud as the one it was calibrated on. In FL Studio the Power
// slider makes up for that by hand. Here every song is measured once and its analysis level is evened out.
const REFERENCE_LEVEL = -5.3; // dB, the loud parts of the calibration song
const LEVEL_BLOCK = 0.4; // seconds
const MEASURE_BYTES = 24 * 1024 * 1024; // enough for the loud parts, without fetching a huge file twice
const MAX_BOOST = 12;
const MAX_CUT = 3;

let songGain = 0;
let shownGain = 0;

async function readStart(response) {
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (size < MEASURE_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
    }
    reader.cancel().catch(() => {});
    return new Blob(chunks).arrayBuffer();
}

/** Loudness of the loud parts of a song: the 95th percentile of its 0.4 s blocks, in dB. */
async function measureLevel(url) {
    const key = `level:${url}`;
    try {
        const saved = localStorage.getItem(key);
        if (saved !== null) return Number(saved);
    } catch (_) { /* no storage: measure every time */ }

    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const audio = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await readStart(response));
    const left = audio.getChannelData(0);
    const right = audio.getChannelData(audio.numberOfChannels - 1);
    const size = Math.round(LEVEL_BLOCK * audio.sampleRate);
    const blocks = [];
    for (let start = 0; start + size <= left.length; start += size) {
        let sum = 0;
        let count = 0;
        for (let i = start; i < start + size; i += 3) {
            const v = (left[i] + right[i]) / 2;
            sum += v * v;
            count++;
        }
        blocks.push(sum / count);
    }
    if (!blocks.length) return REFERENCE_LEVEL;
    blocks.sort((a, b) => a - b);
    const level = 10 * Math.log10(blocks[Math.floor((blocks.length - 1) * 0.95)] + 1e-12);
    try {
        localStorage.setItem(key, level.toFixed(2));
    } catch (_) { /* no storage: measure every time */ }
    return level;
}

audioEl.addEventListener("loadedmetadata", async () => {
    const url = audioEl.src;
    songGain = 0;
    try {
        const level = await measureLevel(url);
        if (audioEl.src !== url) return; // another song has started meanwhile
        songGain = Math.max(-MAX_CUT, Math.min(MAX_BOOST, REFERENCE_LEVEL - level));
    } catch (err) {
        console.warn("Could not measure the song level:", err);
    }
});

// A shared tab cannot be measured in advance: its level follows from the last minute of sound
const LIVE_BLOCKS = 150;
const LIVE_START_GAIN = 6; // streaming services play softer than the calibration song
let liveBlocks = [];
let liveTime = 0;

function startLiveLevel() {
    liveBlocks = [];
    liveTime = 0;
    songGain = LIVE_START_GAIN;
}

function followLiveLevel(samples, dt) {
    liveTime += dt;
    if (liveTime < LEVEL_BLOCK) return;
    liveTime = 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i += 3) sum += samples[i] * samples[i];
    const level = 10 * Math.log10(sum / Math.ceil(samples.length / 3) + 1e-12);
    if (level < -45) return; // silence between songs
    liveBlocks.push(level);
    if (liveBlocks.length > LIVE_BLOCKS) liveBlocks.shift();
    if (liveBlocks.length < 8) return;
    const sorted = [...liveBlocks].sort((a, b) => a - b);
    const loud = sorted[Math.floor((sorted.length - 1) * 0.95)];
    songGain = Math.max(-MAX_CUT, Math.min(MAX_BOOST, REFERENCE_LEVEL - loud));
}

let audioClock = 0;

/** Bar levels for this frame. */
function readLevels(dt) {
    const { audioCtx, tap, samples, spaceBar } = player;
    tap.getFloatTimeDomainData(samples);
    if (player.live) followLiveLevel(samples, dt);
    shownGain += (songGain - shownGain) * Math.min(1, dt * 3); // no visible jump
    spaceBar.setGain(shownGain);

    // A smooth clock that follows the blocky audio clock
    const newest = audioCtx.currentTime;
    const before = audioClock;
    if (audioCtx.state === "running") audioClock += dt;
    const error = newest - BLOCK_MARGIN - audioClock;
    audioClock += Math.abs(error) > 0.1 ? error : error * 0.05;
    audioClock = Math.max(before, Math.min(audioClock, newest));

    return spaceBar.update(samples, audioClock - before, newest - audioClock);
}

// ---- Bars ----

const BARS = 63;
const BAR_PITCH = 25;
const BAR_WIDTH = 17;
const BARS_LEFT = 176;
const BARS_BOTTOM = 543;
const SHADOW_PAD = 12;

// A colour here is [red, green, blue, wheel]. The last one is the share of the RGB wheel, from 0 to 1. The first three
// are already lowered by that share, so that colours and wheel can fade into each other: see onWheel().
let barColor = [255, 255, 255, 0];

// ---- RGB wheel ----

// All colours in a circle that turns clockwise around the middle of the bars. The bars only reach into its top half.
const PASTEL = 0.6; // share of white
const WHEELS = { RGB: [0, 0, 0, 1], "RGB Pastel": [255 * PASTEL, 255 * PASTEL, 255 * PASTEL, 1 - PASTEL] }; // by name in the genre list
const WHEEL_SECONDS = 6; // for one turn
const WHEEL_X = BARS_LEFT + ((BARS - 1) * BAR_PITCH + BAR_WIDTH) / 2;
const WHEEL_STRETCH = 2.5; // the bars are much wider than high; this gives low bars more than one colour too
const RAINBOW = [[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255]];
const WHEEL_STEPS = 180; // the wheel turns in steps of 2 degrees, 30 per second: too small to see, and half the work
let wheelTurn = 0; // 0-1

/** Where a spot is on the wheel, 0-1. dx and dy: the distance from its middle, in stage units. */
const wheelPlace = (dx, dy) => Math.atan2(dy * WHEEL_STRETCH, dx) / (2 * Math.PI);

function rainbowAt(place) {
    const step = (place - Math.floor(place)) * 6;
    const from = Math.floor(step) % 6;
    return RAINBOW[from].map((v, i) => v + (RAINBOW[(from + 1) % 6][i] - v) * (step - Math.floor(step)));
}
const wheelAt = (dx, dy) => rainbowAt(wheelPlace(dx, dy) - wheelTurn);

// The part of the wheel behind the bars as a tiny picture: one pixel wide per bar, stretched when it is drawn. The
// browser smooths the pixels. A real gradient would have to be worked out again for every bar in every frame.
const STRIP_ROWS = 32;
const STRIP_HEIGHT = 512; // stage units, more than the longest bar
const RAINBOW_SIZE = 1024;
const rainbow = Float32Array.from({ length: RAINBOW_SIZE * 3 }, (_, i) => rainbowAt(Math.floor(i / 3) / RAINBOW_SIZE)[i % 3]);
const strip = document.createElement("canvas");
strip.width = BARS;
strip.height = STRIP_ROWS;
const stripCtx = strip.getContext("2d");
const stripImage = stripCtx.createImageData(BARS, STRIP_ROWS);
const stripPlaces = Float32Array.from({ length: BARS * STRIP_ROWS }, (_, i) => wheelPlace(
    BARS_LEFT + (i % BARS) * BAR_PITCH + BAR_WIDTH / 2 - WHEEL_X,
    -STRIP_HEIGHT * (1 - (Math.floor(i / BARS) + 0.5) / STRIP_ROWS)));
let stripShows = "";

function updateStrip(color) {
    const shows = `${wheelTurn},${color}`;
    if (shows === stripShows) return;
    stripShows = shows;
    const { data } = stripImage;
    for (let i = 0, p = 0; i < stripPlaces.length; i++, p += 4) {
        const place = stripPlaces[i] - wheelTurn;
        const from = Math.floor((place - Math.floor(place)) * RAINBOW_SIZE) % RAINBOW_SIZE * 3;
        for (let c = 0; c < 3; c++) data[p + c] = color[c] + rainbow[from + c] * color[3];
        data[p + 3] = 255;
    }
    stripCtx.putImageData(stripImage, 0, 0);
}

/** The final [red, green, blue] of a colour at a place on the wheel. Straight up by default. */
const onWheel = (color, dx = 0, dy = -1) => (color[3] ? wheelAt(dx, dy).map((v, i) => color[i] + v * color[3]) : color.slice(0, 3));

const css = (color) => `rgb(${color.map(Math.round).join(",")})`;

// Soft shadow behind a bar, drawn once and stretched to the bar's length
const shadowSprite = document.createElement("canvas");
shadowSprite.width = BAR_WIDTH + SHADOW_PAD * 2;
shadowSprite.height = 40 + SHADOW_PAD * 2;
(() => {
    const s = shadowSprite.getContext("2d");
    s.shadowColor = "black";
    s.shadowBlur = 10;
    s.shadowOffsetX = 1000; // draw the bar itself out of view, only its shadow lands on the sprite
    s.fillRect(SHADOW_PAD - 1000, SHADOW_PAD, BAR_WIDTH, 40);
})();

function drawBarShadow(ctx, x, length) {
    const w = shadowSprite.width;
    const cap = SHADOW_PAD * 2;
    const left = x + 2 - SHADOW_PAD;
    const top = BARS_BOTTOM - length - 2 - SHADOW_PAD;
    const height = length + SHADOW_PAD * 2;
    const end = Math.min(cap, height / 2);
    ctx.drawImage(shadowSprite, 0, 0, w, end, left, top, w, end);
    if (height > end * 2) ctx.drawImage(shadowSprite, 0, cap, w, 8, left, top + end, w, height - end * 2);
    ctx.drawImage(shadowSprite, 0, shadowSprite.height - end, w, end, left, top + height - end, w, end);
}

const lengths = new Float64Array(BARS);

function drawBars(ctx, levels) {
    // Even bars are the 32 points, odd bars the average of their neighbours
    for (let i = 0; i < BARS; i++) {
        const x = i >> 1;
        lengths[i] = SpaceBar.barLength(i % 2 ? (levels[x] + levels[x + 1]) / 2 : levels[x]);
        drawBarShadow(ctx, BARS_LEFT + i * BAR_PITCH, lengths[i]);
    }
    if (barColor[3]) {
        updateStrip(barColor);
        for (let i = 0; i < BARS; i++) {
            const part = Math.min(1, lengths[i] / STRIP_HEIGHT) * STRIP_ROWS;
            if (part > 0) ctx.drawImage(strip, i, STRIP_ROWS - part, 1, part, BARS_LEFT + i * BAR_PITCH, BARS_BOTTOM - lengths[i], BAR_WIDTH, lengths[i]);
        }
        return;
    }
    ctx.fillStyle = css(barColor.slice(0, 3));
    for (let i = 0; i < BARS; i++) {
        ctx.fillRect(BARS_LEFT + i * BAR_PITCH, BARS_BOTTOM - lengths[i], BAR_WIDTH, lengths[i]);
    }
}

function parseColor(color) {
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    return Array.from(probe.getImageData(0, 0, 1, 1).data.slice(0, 3));
}

const { markerAt, mixAt } = window.genreMarkers;
const { allMarkers } = window.mixSongs;
const CHANGE_SECONDS = 1; // for a change by hand, or a genre that was found while the song plays
let fieldColor = [255, 255, 255, 0]; // of the stars and the soda
let colored = { Audio: null, markers: [], bars: [barColor], field: [fieldColor] }; // the song that gives the colour
let shownMarker = -1;
let changeFrom = null; // { bars, field }: the colours before that change
let changeTime = 0;

const mixColors = (a, b, mix) => (mix <= 0 ? a : mix >= 1 ? b : a.map((v, i) => v + (b[i] - v) * mix));

/** The colour of a genre, or its own colour when it has one. Works for a song and for a marker. */
function colorOf(item) {
    const genres = settings.genreColors || {};
    return parseHex(item.Color) || (Object.hasOwn(genres, item.Genre) ? genres[item.Genre] : genres.Default) || "#FFFFFF";
}

/** What you hear right now, in seconds: the sound comes a little later than the player says. */
function heardTime() {
    const time = audioEl.currentTime || 0;
    if (audioEl.paused) return time;
    return Math.max(0, time - player.soundDelay - (player.audioCtx.outputLatency || player.audioCtx.baseLatency || 0));
}

/** Uses the colours of a song and its markers. A new song starts in its own colour at once, a change by hand fades. */
function changeColor(item) {
    const isNew = colored.Audio !== item.Audio;
    const markers = allMarkers(item); // also those of the songs in a mix
    const stops = [item, ...markers];
    const field = stops.map((stop) => (Object.hasOwn(WHEELS, stop.Genre) && !parseHex(stop.Color) ? WHEELS[stop.Genre] : [...parseColor(colorOf(stop)), 0]));
    colored = {
        Audio: item.Audio, markers, field,
        bars: stops.map((stop, i) => (settings.genreColorsActive || parseHex(stop.Color) ? field[i] : [255, 255, 255, 0]))
    };
    changeFrom = isNew ? null : { bars: barColor, field: fieldColor };
    changeTime = 0;
    shownMarker = markerAt(markers, isNew ? 0 : heardTime());
    fillField(); // only does something for the first song
    document.dispatchEvent(new Event("songcolour")); // the menu shows the genre
}

const hasSwitches = () => colored.markers.length > 0;
/** The song itself, or the marker that has been reached: what gives the colour now. */
const currentGenre = () => colored.markers[shownMarker] || song;

// Every star line has the colour of its own place on the wheel, from a list that is made once
const LINE_COLORS = 90;
let lineColors = [];
let linesFor = "";
let wheelTime = 0;
function lineColor(x, y) {
    const scale = 1920 / FIELD_WIDTH; // from the units of the field to those of the bars
    const place = wheelPlace(x * scale - WHEEL_X, y * scale - BARS_BOTTOM) - wheelTurn;
    return lineColors[Math.floor((place - Math.floor(place)) * LINE_COLORS) % LINE_COLORS];
}

// The logo that songs without a cover have, see genre-picker.js
const coverImages = [document.getElementById("cover"), document.getElementById("coverNew")];
function paintLogo(color) {
    for (const image of coverImages) {
        const wanted = isLogo(image) ? color : "";
        if (image.dataset.color === wanted) continue;
        image.dataset.color = image.style.backgroundColor = wanted;
    }
}

function updateColors(dt) {
    const time = heardTime();
    const { from, to, mix } = mixAt(colored.markers, time);
    const at = (colors) => mixColors(colors[from + 1], colors[to + 1], mix);
    barColor = at(colored.bars);
    fieldColor = at(colored.field);
    if (changeFrom) {
        changeTime += dt / CHANGE_SECONDS;
        barColor = mixColors(changeFrom.bars, barColor, changeTime);
        fieldColor = mixColors(changeFrom.field, fieldColor, changeTime);
        if (changeTime >= 1) changeFrom = null;
    }
    wheelTime = (wheelTime + dt / WHEEL_SECONDS) % 1;
    wheelTurn = Math.floor(wheelTime * WHEEL_STEPS) / WHEEL_STEPS;
    particleColor = css(onWheel(fieldColor));
    paintLogo(logoColor(onWheel(fieldColor)));
    lineColorAt = fieldColor[3] ? lineColor : null;
    if (lineColorAt && String(fieldColor) !== linesFor) {
        linesFor = String(fieldColor);
        lineColors = Array.from({ length: LINE_COLORS }, (_, i) => css(rainbowAt(i / LINE_COLORS).map((v, c) => fieldColor[c] + v * fieldColor[3])));
    }
    if (from !== shownMarker) {
        shownMarker = from;
        document.dispatchEvent(new Event("songcolour"));
    }
}

// ---- Stage and loop ----

// Without a background picture the canvas can be fully opaque, which is cheaper to put on screen
const BASE_COLOR = "#0C0C0C";
const hasBackground = Boolean(settings.background && settings.background.active);
const stageCtx = stage.getContext("2d", { alpha: hasBackground });

// Sharp by default. If the device cannot keep up, the resolution goes down a step.
const QUALITY = [1, 0.75, 0.55];
let quality = 0;

function fitStage() {
    const width = Math.min(2560, Math.max(640, window.innerWidth * (window.devicePixelRatio || 1)));
    const target = Math.round(width * QUALITY[quality]);
    if (stage.width === target) return;
    stage.width = target;
    stage.height = Math.round(target * 9 / 16);
}
fitStage();
window.addEventListener("resize", fitStage);

let slowFrames = 0;
let frames = 0;

function watchSpeed(dt) {
    if (document.hidden || dt > 0.25) return;
    frames++;
    if (dt > 0.021) slowFrames++; // slower than about 48 fps
    if (frames < 120) return;
    if (slowFrames > 40 && quality < QUALITY.length - 1) {
        quality++;
        fitStage();
    }
    frames = slowFrames = 0;
}

// "stars" or "soda", chosen in the menu and remembered in this browser
let background = "stars";
let soda = null;
try {
    if (localStorage.getItem("background") === "soda") background = "soda";
} catch (_) { /* no storage: start with the stars */ }

function setBackground(name) {
    background = name;
    try {
        localStorage.setItem("background", name);
    } catch (_) { /* no storage: only for this visit */ }
}

let lastFrame = performance.now();

function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.max(0, now - lastFrame) / 1000;
    lastFrame = now;
    watchSpeed(dt);

    const levels = readLevels(dt);
    updateColors(dt);
    particleSpeed(player.spaceBar.kick() * 100);

    const { width, height } = stage;
    stageCtx.setTransform(1, 0, 0, 1, 0, 0);
    if (hasBackground) stageCtx.clearRect(0, 0, width, height);

    if (background === "soda") {
        soda = soda || Soda.createSoda();
        soda.draw(stageCtx, dt, onWheel(fieldColor), player.spaceBar.bands());
    } else if (settings.particles) {
        // Capped, so returning to a background tab does not spawn a burst
        updateField(Math.min(dt * 1000, 100));
        stageCtx.drawImage(updateBackdrop(width, height, hasBackground ? null : BASE_COLOR), 0, 0);
        stageCtx.setTransform(width / FIELD_WIDTH, 0, 0, width / FIELD_WIDTH, 0, 0);
        drawField(stageCtx);
    } else if (!hasBackground) {
        stageCtx.fillStyle = BASE_COLOR;
        stageCtx.fillRect(0, 0, width, height);
    }

    stageCtx.setTransform(width / 1920, 0, 0, width / 1920, 0, 0);
    drawBars(stageCtx, levels);
}
requestAnimationFrame(frame);

function particleSpeed(percent) {
    animationSpeed = Math.max(0, Math.min(100, percent)) / 100 * 5 + 0.5;
}
