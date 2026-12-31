// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Kai Schallenberg

// Particles, lines and clouds. visualizer.js calls updateField(), updateBackdrop() and drawField() once per frame.

// Drawing units of the particle field; the engine scales them to the canvas
const FIELD_WIDTH = 1536;
const FIELD_HEIGHT = 864;

// Clouds are soft blurs, so they are drawn on a small canvas and scaled up.
// 1% opacity is too faint for 8-bit colour, so they are drawn at 4% and the whole layer at 25%.
const CLOUD_SCALE = 1 / 8;
const CLOUD_OPACITY = 0.04;
const CLOUD_LAYER_OPACITY = 0.25;
const CLOUD_SPRITE_RADIUS = 32;
const cloudCanvas = document.createElement('canvas');
cloudCanvas.width = FIELD_WIDTH * CLOUD_SCALE;
cloudCanvas.height = FIELD_HEIGHT * CLOUD_SCALE;
const cloudCtx = cloudCanvas.getContext('2d');
const greySprite = document.createElement('canvas');
const colorSprite = document.createElement('canvas');
let colorSpriteColor = '';
let colorSpriteTime = 0;
const CLOUD_COLOR_MS = 200; // clouds are so faint that a colour that keeps changing needs only a few steps per second

// One pre-drawn dot, much cheaper than a circle path per particle
const DOT_RADIUS = 3;
const dotSprite = document.createElement('canvas');
dotSprite.width = dotSprite.height = DOT_RADIUS * 2;
const dotCtx = dotSprite.getContext('2d');
dotCtx.fillStyle = '#FFFFFF';
dotCtx.arc(DOT_RADIUS, DOT_RADIUS, DOT_RADIUS, 0, Math.PI * 2);
dotCtx.fill();

let particles = [];
let lines = [];
let clouds = [];

let particleColor = '#FFFFFF'; // visualizer.js sets it every frame; everything on screen follows
let lineColorAt = null; // (x, y) => colour, when it depends on the place
let animationSpeed = 3;

const baseParticleSpawnInterval = 100;
const baseLineSpawnInterval = 1500;
const baseCloudSpawnInterval = 400;

let particleSpawnTimeAccumulator = 0;
let lineSpawnTimeAccumulator = 0;
let cloudSpawnTimeAccumulator = 0;

function randomBetween(min, max) {
    return Math.random() * (max - min) + min;
}

function generateParticle() {
    const radius = randomBetween(0.5, 1.5);
    particles.push({
        x: -radius * randomBetween(1, 3),
        y: FIELD_HEIGHT * randomBetween(0.3, 0.75),
        radius,
        opacity: randomBetween(0.2, 0.7),
        speedX: randomBetween(0.2, 0.7),
        speedY: randomBetween(-0.25, 0.25)
    });
}

function generateCloud() {
    const radius = randomBetween(50, 200);
    clouds.push({
        x: -radius * randomBetween(1, 3),
        y: FIELD_HEIGHT * randomBetween(0.4, 0.6),
        radius,
        grey: Math.random() < 0.6,
        speedX: randomBetween(0.2, 0.7),
        speedY: randomBetween(-0.25, 0.25)
    });
}

function generateLine() {
    const angle = randomBetween(-0.5, 0.5) * Math.PI / 4;
    const length = randomBetween(3, 7);
    const speed = randomBetween(0.2, 0.7);
    lines.push({
        x: -randomBetween(50, 150),
        y: FIELD_HEIGHT * randomBetween(0.05, 0.95),
        radius: length, // reach, for the off-screen check
        dx: length * Math.cos(angle),
        dy: length * Math.sin(angle),
        speedX: speed * Math.cos(angle),
        speedY: speed * Math.sin(angle)
    });
}

// One pre-drawn blur per colour, instead of a new gradient per cloud per frame
function drawCloudSprite(sprite, color) {
    const r = CLOUD_SPRITE_RADIUS;
    sprite.width = sprite.height = r * 2; // also clears it
    const spriteCtx = sprite.getContext('2d');
    const gradient = spriteCtx.createRadialGradient(r, r, r * 0.5, r, r, r);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    spriteCtx.fillStyle = gradient;
    spriteCtx.fillRect(0, 0, r * 2, r * 2);
}
drawCloudSprite(greySprite, '#B0B0B0');

function spawn(accumulated, baseInterval, generate) {
    const interval = baseInterval / animationSpeed;
    while (accumulated >= interval) {
        generate();
        accumulated -= interval;
    }
    return accumulated;
}

// Moves everything and drops what has left the screen (items start left of it, so that side does not count)
function advance(items, distance) {
    let kept = 0;
    for (const item of items) {
        item.x += item.speedX * distance;
        item.y += item.speedY * distance;
        if (item.x - item.radius <= FIELD_WIDTH &&
            item.y + item.radius >= 0 &&
            item.y - item.radius <= FIELD_HEIGHT) {
            items[kept++] = item;
        }
    }
    items.length = kept;
}

/** Moves the field on by deltaTime milliseconds. */
function updateField(deltaTime) {
    particleSpawnTimeAccumulator = spawn(particleSpawnTimeAccumulator + deltaTime, baseParticleSpawnInterval, generateParticle);
    lineSpawnTimeAccumulator = spawn(lineSpawnTimeAccumulator + deltaTime, baseLineSpawnInterval, generateLine);
    cloudSpawnTimeAccumulator = spawn(cloudSpawnTimeAccumulator + deltaTime, baseCloudSpawnInterval, generateCloud);

    const distance = animationSpeed * (deltaTime / 16.67);
    advance(particles, distance);
    advance(lines, distance);
    advance(clouds, distance);
}

// Runs the field ahead on page load, so the screen starts full instead of filling up from the left.
// The slowest items need about 45 seconds to cross the screen at this speed.
let fieldFilled = false;
function fillField() {
    if (fieldFilled) return;
    fieldFilled = true;
    const speed = animationSpeed;
    animationSpeed = 3;
    for (let time = 0; time < 60000; time += 100) updateField(100);
    animationSpeed = speed;
}

function drawCloudCanvas() {
    cloudCtx.globalCompositeOperation = 'source-over';
    cloudCtx.clearRect(0, 0, cloudCanvas.width, cloudCanvas.height);
    cloudCtx.globalCompositeOperation = 'lighter';
    cloudCtx.globalAlpha = CLOUD_OPACITY;
    if (colorSpriteColor !== particleColor && performance.now() - colorSpriteTime > CLOUD_COLOR_MS) {
        drawCloudSprite(colorSprite, colorSpriteColor = particleColor);
        colorSpriteTime = performance.now();
    }
    for (const c of clouds) {
        const size = c.radius * 2 * CLOUD_SCALE;
        cloudCtx.drawImage(c.grey ? greySprite : colorSprite, (c.x - c.radius) * CLOUD_SCALE, (c.y - c.radius) * CLOUD_SCALE, size, size);
    }
}

// The finished backdrop (base colour plus clouds) at full size. Scaling the clouds up is by far the most
// expensive step, and they move slowly, so only one strip of the backdrop is refreshed per frame.
const BACKDROP_STRIPS = 4;
const backdrop = document.createElement('canvas');
let backdropStrip = 0;

/** Returns the backdrop at the given size. baseColor null keeps it transparent. */
function updateBackdrop(width, height, baseColor) {
    const resized = backdrop.width !== width || backdrop.height !== height;
    if (resized) {
        backdrop.width = width;
        backdrop.height = height;
        backdropStrip = 0;
    }
    const ctx = backdrop.getContext('2d');
    for (let n = resized ? BACKDROP_STRIPS : 1; n > 0; n--) {
        if (backdropStrip === 0) drawCloudCanvas();
        const y = Math.round(height * backdropStrip / BACKDROP_STRIPS);
        const end = Math.round(height * (backdropStrip + 1) / BACKDROP_STRIPS);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, y, width, end - y);
        ctx.clip();
        ctx.clearRect(0, y, width, end - y);
        if (baseColor) {
            ctx.fillStyle = baseColor;
            ctx.fillRect(0, y, width, end - y);
        }
        ctx.globalAlpha = CLOUD_LAYER_OPACITY;
        ctx.drawImage(cloudCanvas, 0, 0, width, height);
        ctx.restore();
        backdropStrip = (backdropStrip + 1) % BACKDROP_STRIPS;
    }
    return backdrop;
}

/** Draws the dots and lines; the context must be scaled so that FIELD_WIDTH x FIELD_HEIGHT covers the canvas. */
function drawField(ctx) {
    for (const p of particles) {
        ctx.globalAlpha = p.opacity;
        ctx.drawImage(dotSprite, p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2);
    }
    ctx.globalAlpha = 1;

    ctx.lineWidth = 2;
    ctx.strokeStyle = particleColor;
    for (const line of lines) {
        if (lineColorAt) ctx.strokeStyle = lineColorAt(line.x, line.y);
        ctx.beginPath();
        ctx.moveTo(line.x, line.y);
        ctx.lineTo(line.x + line.dx, line.y + line.dy);
        ctx.stroke();
    }
}
