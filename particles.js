// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Kai Schallenberg

const canvas = document.getElementById('particleCanvas');
const ctx = canvas.getContext('2d');

// Fixed drawing size; CSS scales it to the page
const FIELD_WIDTH = 1536;
const FIELD_HEIGHT = 864;

// Clouds are soft blurs, so they are drawn on a small canvas and scaled up.
// 1% opacity is too faint for 8-bit colour, so they are drawn at 4% and the whole layer at 25%.
const CLOUD_SCALE = 1 / 4;
const CLOUD_OPACITY = 0.04;
const CLOUD_LAYER_OPACITY = 0.25;
const CLOUD_SPRITE_RADIUS = 64;
const cloudCanvas = document.createElement('canvas');
const cloudCtx = cloudCanvas.getContext('2d');
const cloudSprites = new Map();

// Longest time one frame may simulate, so returning to a background tab does not spawn a burst
const MAX_DELTA = 100;

let particles = [];
let lines = [];
let clouds = [];

let particleColor = '#FFFFFF';
let animationSpeed = 3;
let lastTimestamp = 0;

const baseParticleSpawnInterval = 100;
const baseLineSpawnInterval = 1500;
const baseCloudSpawnInterval = 400;

let particleSpawnTimeAccumulator = 0;
let lineSpawnTimeAccumulator = 0;
let cloudSpawnTimeAccumulator = 0;

window.addEventListener('load', () => {
    if (!settings.particles) return;
    canvas.width = FIELD_WIDTH;
    canvas.height = FIELD_HEIGHT;
    cloudCanvas.width = FIELD_WIDTH * CLOUD_SCALE;
    cloudCanvas.height = FIELD_HEIGHT * CLOUD_SCALE;
    lastTimestamp = performance.now();
    requestAnimationFrame(animate);
});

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
        sprite: cloudSprite(Math.random() < 0.6 ? '#B0B0B0' : particleColor),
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
        color: particleColor,
        speedX: speed * Math.cos(angle),
        speedY: speed * Math.sin(angle)
    });
}

// One pre-drawn blur per colour, instead of a new gradient per cloud per frame
function cloudSprite(color) {
    let sprite = cloudSprites.get(color);
    if (!sprite) {
        const r = CLOUD_SPRITE_RADIUS;
        sprite = document.createElement('canvas');
        sprite.width = sprite.height = r * 2;
        const spriteCtx = sprite.getContext('2d');
        const gradient = spriteCtx.createRadialGradient(r, r, r * 0.5, r, r, r);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
        spriteCtx.fillStyle = gradient;
        spriteCtx.fillRect(0, 0, r * 2, r * 2);
        cloudSprites.set(color, sprite);
    }
    return sprite;
}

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

function drawParticles() {
    ctx.fillStyle = '#FFFFFF';
    for (const p of particles) {
        ctx.globalAlpha = p.opacity;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
}

function drawLines() {
    ctx.lineWidth = 2;
    for (const line of lines) {
        ctx.strokeStyle = line.color;
        ctx.beginPath();
        ctx.moveTo(line.x, line.y);
        ctx.lineTo(line.x + line.dx, line.y + line.dy);
        ctx.stroke();
    }
}

function drawClouds() {
    cloudCtx.clearRect(0, 0, cloudCanvas.width, cloudCanvas.height);
    cloudCtx.globalAlpha = CLOUD_OPACITY;
    cloudCtx.globalCompositeOperation = 'lighter';
    for (const c of clouds) {
        const size = c.radius * 2 * CLOUD_SCALE;
        cloudCtx.drawImage(c.sprite, (c.x - c.radius) * CLOUD_SCALE, (c.y - c.radius) * CLOUD_SCALE, size, size);
    }
    ctx.globalAlpha = CLOUD_LAYER_OPACITY;
    ctx.drawImage(cloudCanvas, 0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    ctx.globalAlpha = 1;
}

function animate(timestamp) {
    const deltaTime = Math.min(Math.max(0, timestamp - lastTimestamp), MAX_DELTA);
    lastTimestamp = timestamp;

    particleSpawnTimeAccumulator = spawn(particleSpawnTimeAccumulator + deltaTime, baseParticleSpawnInterval, generateParticle);
    lineSpawnTimeAccumulator = spawn(lineSpawnTimeAccumulator + deltaTime, baseLineSpawnInterval, generateLine);
    cloudSpawnTimeAccumulator = spawn(cloudSpawnTimeAccumulator + deltaTime, baseCloudSpawnInterval, generateCloud);

    const distance = animationSpeed * (deltaTime / 16.67);
    advance(particles, distance);
    advance(lines, distance);
    advance(clouds, distance);

    ctx.clearRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    drawParticles();
    drawLines();
    drawClouds();
    requestAnimationFrame(animate);
}
