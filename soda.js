// "Soda" background: the FL Studio plugin "Fizzualizer.zgeproj", ported to the browser.
// A gradient with fizz rising from the bottom, bokeh dots, sparkles and a soft edge glow. Speed, size and glow follow the bass.
//
// The formulas and constants are the plugin's own; change them only if they change in the plugin.
// Only the colour differs: it comes from the genre of the song instead of the plugin's colour sliders.
// The scene is 17.4 units high (HALF_H above and below the middle), y points up.
(function (root) {
    "use strict";

    // ---- Plugin sliders (values saved in Fizzualizer.zgeproj) ----
    const SLIDERS = {
        gradientStart: 0.5, gradientStrength: 1, grain: 0.7, edgeGlow: 0.6,
        bokehAmount: 0.35, bokehSize: 0.5, sparkleAmount: 0.5,
        spawnCenter: 0.5, spawnSpread: 1, fanAngle: 0.15, spawnDistance: 0.3, // Spawn Location is Bottom
        speed: 0.22, bassReactivity: 1, bassSensitivity: 0.3
    };

    const HALF_H = 8.7;
    const BOKEH = 160; // particles 0-159 are bokeh dots, 160-207 sparkles
    const PARTICLES = 208;
    const GRAINS = 4800;
    const GRAIN_ZONE = HALF_H * 2 * 0.46;
    const STEP = 1 / 60; // the plugin smooths once per frame, at 60 frames per second
    const BACKGROUND = 0.047;

    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const hash = (v) => { const h = Math.sin(v) * 43758.5453; return h - Math.floor(h); };

    /** Loudest of the lowest bands, from 0 (silent) to 1. */
    function bassLevel(bands) {
        const from = Math.floor(bands.length * 0.02);
        const to = Math.floor(bands.length * 0.07) + 1;
        let level = 0;
        for (let i = from; i < to; i++) level = Math.max(level, bands[i]);
        return clamp((level * (0.6 + 4 * SLIDERS.bassSensitivity) - 0.15) / 0.85, 0, 1);
    }

    /** Everything that moves. */
    function createScene(random = Math.random) {
        const particles = Array.from({ length: PARTICLES }, () => ({}));
        const rise = Float64Array.from({ length: GRAINS }, (_, i) => hash(i * 91.345 + 5));
        const pace = Float64Array.from({ length: GRAINS }, (_, i) => { const h = Math.sin(i * 47.713 + 9) * 24634.6345; return h - Math.floor(h); });
        const scene = { particles, bass: 0, glow: 0, clock: 0, rise, pace, halfW: HALF_H * 16 / 9 };
        const react = SLIDERS.bassReactivity;
        const baseSpeed = 0.1 + SLIDERS.speed * 3;
        let debt = 0;

        function spawn(p, anywhere) {
            const angle = (random() * 2 - 1) * SLIDERS.fanAngle * 1.2217;
            const depth = 0.35 + 0.65 * random(); // far away is small and slow
            p.x = (SLIDERS.spawnCenter - 0.5) * 2 * scene.halfW + (random() * 2 - 1) * SLIDERS.spawnSpread * scene.halfW * 1.1;
            p.y = -HALF_H * (1.04 + SLIDERS.spawnDistance * 0.5);
            p.dx = -Math.sin(angle) * depth;
            p.dy = Math.cos(angle) * depth;
            p.size = (0.5 + random()) * (0.55 + 0.45 * depth);
            p.random = random();
            if (anywhere) {
                p.x = (random() * 2 - 1) * scene.halfW;
                p.y = (random() * 2 - 1) * HALF_H;
            }
        }
        particles.forEach((p) => spawn(p, true));

        scene.update = (dt, bands) => {
            dt = Math.min(dt, 0.1);
            const level = bassLevel(bands);
            for (debt += dt; debt >= STEP; debt -= STEP) {
                scene.bass += (level - scene.bass) * (level > scene.bass ? 0.6 : 0.06);
                scene.glow += (level - scene.glow) * (level > scene.glow ? 0.8 : 0.2);
            }
            const speed = (1 - react) + react * (0.5 + 4.5 * scene.bass);
            scene.clock += dt * speed;
            particles.forEach((p, i) => {
                const distance = baseSpeed * (i < BOKEH ? 0.6 : 1.6) * speed * dt;
                p.x += p.dx * distance;
                p.y += p.dy * distance;
                if (p.y > HALF_H * 1.08 || Math.abs(p.x) > scene.halfW * 1.15) spawn(p, false);
            });
        };
        return scene;
    }

    /** Colour of the background at height t (0 = top, 1 = bottom), without the top vignette. */
    function gradientAt(t, color, bass, out) {
        const start = Math.max(0.05, SLIDERS.gradientStart - 0.012 * bass * SLIDERS.bassReactivity);
        const u = clamp((t - start) / (1 - start), 0, 0.999);
        const alpha = (1 - Math.pow(1 - u, 3.4)) * SLIDERS.gradientStrength;
        const grey = 0.05 + 0.35 * u;
        for (let c = 0; c < 3; c++) {
            out[c] = BACKGROUND + (color[c] * (1 - grey) + 0.45 * grey - BACKGROUND) * alpha;
        }
        return out;
    }

    function createSoda() {
        const scene = createScene();
        const rgb = (color) => `rgb(${color.map((v) => Math.round(clamp(v, 0, 1) * 255)).join(",")})`;
        const newCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
        const bell = (d) => Math.pow(1 - d, 2.2); // edge glow, from its middle (0) to its rim (1)

        function mask(width, height, alphaAt) {
            const canvas = newCanvas(width, height);
            const ctx = canvas.getContext("2d");
            const image = ctx.createImageData(width, height);
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const i = (y * width + x) * 4;
                    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
                    image.data[i + 3] = Math.round(255 * clamp(alphaAt((x + 0.5) / width, (y + 0.5) / height), 0, 1));
                }
            }
            ctx.putImageData(image, 0, 0);
            return canvas;
        }
        function tint(target, shape, color) {
            const canvas = target && target.width === shape.width && target.height === shape.height ? target : newCanvas(shape.width, shape.height);
            const ctx = canvas.getContext("2d");
            ctx.globalCompositeOperation = "copy";
            ctx.drawImage(shape, 0, 0);
            ctx.globalCompositeOperation = "source-in";
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            return canvas;
        }
        const dot = (x, y) => (1 - Math.hypot(x - 0.5, y - 0.5) * 2) * 2.2;
        const bokehShape = mask(32, 32, dot);
        const sparkShape = mask(12, 12, dot);

        let color = null; // 0-1, on its way to the colour of the song
        let from = null;
        let to = null;
        let fade = 1;
        let wanted = "";

        let size = 0;
        let sideShape, image, pixels, words, firstRow;
        let bokehSprite, sparkSprite, sideSprite, tinted = "";
        const cycle = new Float64Array(GRAINS).fill(-1);
        const g1 = new Float32Array(GRAINS), g4 = new Float32Array(GRAINS), g6 = new Float32Array(GRAINS), dark = new Uint8Array(GRAINS);

        function resize(ctx, width, height) {
            if (size === width) return;
            size = width;
            // The part with gradient and fizz is composed pixel by pixel, which is far cheaper than 4800 separate drawings
            firstRow = Math.floor(height * Math.min(SLIDERS.gradientStart - 0.015, 0.53));
            image = ctx.createImageData(width, height - firstRow);
            pixels = new Uint8Array(image.data.buffer); // faster than the clamped one, the maths stays within 0-255
            words = new Uint32Array(pixels.buffer);
            const taper = (y) => { // the side glow fades out just below the middle
                const e = clamp((1 - y) * 0.65 * 2 * HALF_H / (HALF_H * 4.16) / 0.12, 0, 1);
                return e * e * (3 - 2 * e);
            };
            sideShape = mask(Math.round(height * 0.14), Math.round(height * 0.65), (x, y) => bell(x) * taper(y));
            tinted = "";
        }

        function updateColor(css, dt) {
            if (css !== wanted) {
                wanted = css;
                to = parseColor(css).map((v) => v / 255);
                from = color || to;
                fade = color ? 0 : 1;
                color = from;
            }
            if (fade < 1) fade = Math.min(1, fade + dt);
            color = from.map((v, c) => v + (to[c] - v) * fade);
            const key = rgb(color);
            if (tinted === key) return;
            tinted = key;
            const [r, g, b] = color;
            bokehSprite = tint(bokehSprite, bokehShape, rgb([r * 0.55, g * 0.5 + 0.1, b * 0.9]));
            sparkSprite = tint(sparkSprite, sparkShape, rgb([0.8 + 0.2 * r, 0.8 + 0.2 * g, 0.8 + 0.2 * b]));
            sideSprite = tint(sideSprite, sideShape, rgb(color.map((v) => v * 1.15)));
        }

        // Opacity of a dot by squared distance from its middle (0-255), so no square root per pixel is needed
        const EDGE = Int32Array.from({ length: 257 }, (_, i) => Math.round(256 * clamp((1 - Math.sqrt(i / 256)) * 2.2, 0, 1)));
        const row = [0, 0, 0];
        const bytes = new Uint8ClampedArray(4);
        const word = new Uint32Array(bytes.buffer);
        bytes[3] = 255;

        function drawLower(ctx, width, height, glow) {
            const rows = height - firstRow;
            for (let y = 0; y < rows; y++) {
                words.fill(rowColor((firstRow + y + 0.5) / height, glow), y * width, (y + 1) * width);
            }

            const unit = height / (2 * HALF_H);
            const { clock, rise, pace, halfW } = scene;
            const tone = color.map((v) => Math.round(v * 0.35 * 255));
            for (let i = 0; i < GRAINS; i++) {
                const climbed = rise[i] + clock * 0.1 * (0.5 + pace[i]) / GRAIN_ZONE;
                const turn = Math.floor(climbed);
                if (turn !== cycle[i]) { // starts again at the bottom, somewhere else
                    cycle[i] = turn;
                    const seed = i + turn * 173.31;
                    g1[i] = hash(seed * 127.1 + 311.7);
                    g4[i] = hash(seed * 269.5 + 183.3);
                    dark[i] = hash(seed * 419.2 + 371.9) > 0.62 ? 1 : 0;
                    g6[i] = hash(seed * 53.7 + 12.1);
                }
                const u = climbed - turn;
                const left = 1 - u;
                const alpha = left * (0.4 + 0.6 * left) * (0.55 + 0.45 * Math.sin(clock + g6[i] * 60)) * SLIDERS.grain * 0.8;
                if (alpha < 0.004) continue; // not visible
                const cx = (g1[i] * 2 * halfW + Math.sin(clock * 0.2 + g6[i] * 40) * 0.12) * unit - 0.5;
                const cy = height - u * GRAIN_ZONE * unit - firstRow - 0.5;
                const radius = (0.055 + 0.06 * g4[i]) / 2 * unit;
                const r = dark[i] ? tone[0] : 255, g = dark[i] ? tone[1] : 255, b = dark[i] ? tone[2] : 255;
                const strength = Math.round(alpha * 256);
                const reach = 256 / (radius * radius);
                const x0 = Math.max(0, Math.ceil(cx - radius)), x1 = Math.min(width - 1, Math.floor(cx + radius));
                const y0 = Math.max(0, Math.ceil(cy - radius)), y1 = Math.min(rows - 1, Math.floor(cy + radius));
                for (let y = y0; y <= y1; y++) {
                    const dy = (y - cy) * (y - cy);
                    for (let x = x0, p = (y * width + x0) * 4; x <= x1; x++, p += 4) {
                        const d = ((x - cx) * (x - cx) + dy) * reach | 0;
                        if (d >= 256) continue;
                        const a = EDGE[d] * strength; // 0-65536
                        const r0 = pixels[p], g0 = pixels[p + 1], b0 = pixels[p + 2];
                        pixels[p] = r0 + ((r - r0) * a + 32768 >> 16);
                        pixels[p + 1] = g0 + ((g - g0) * a + 32768 >> 16);
                        pixels[p + 2] = b0 + ((b - b0) * a + 32768 >> 16);
                    }
                }
            }
            ctx.putImageData(image, 0, firstRow);
        }

        /**
         * Colour of one row of pixels, as a word for the image: background, vignette, gradient, and the glow along the
         * top and across the middle. All of these run the full width, so a row needs only one colour.
         */
        function rowColor(t, glow) {
            gradientAt(t, color, scene.bass, row);
            const vignette = t < 0.11 ? 0.085 * (1 - t / 0.11) ** 2 : 0;
            const top = t < 0.14 ? glow * bell(t / 0.14) : 0;
            const fromMiddle = Math.abs(t - 0.5) / 0.14;
            const middle = fromMiddle < 1 ? glow * bell(fromMiddle) : 0;
            for (let c = 0; c < 3; c++) {
                const bright = Math.min(1, color[c] * 1.15);
                let v = row[c] + (color[c] - row[c]) * vignette;
                v += (bright - v) * top;
                v += (bright - v) * middle;
                bytes[c] = v * 255;
            }
            return word[0];
        }

        // The upper half has no fizz: neighbouring rows of the same colour are filled in one go
        function drawUpper(ctx, width, height, glow) {
            let start = 0;
            let last = rowColor(0.5 / height, glow);
            for (let y = 1; y <= firstRow; y++) {
                const next = y < firstRow ? rowColor((y + 0.5) / height, glow) : -1;
                if (next === last) continue;
                ctx.fillStyle = `rgb(${last & 255},${last >> 8 & 255},${last >> 16 & 255})`;
                ctx.fillRect(0, start, width, y - start);
                start = y;
                last = next;
            }
        }

        /** Draws the whole background. css: the colour of the song. bands: FL-style band levels, for the bass. */
        function draw(ctx, dt, css, bands) {
            const { width, height } = ctx.canvas;
            resize(ctx, width, height);
            scene.update(dt, bands);
            updateColor(css, dt);
            const unit = height / (2 * HALF_H);
            const middleX = width / 2;
            const middleY = height / 2;
            const react = SLIDERS.bassReactivity;

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalAlpha = 1;
            const glow = clamp(0.15 * SLIDERS.edgeGlow * (0.22 + 1.1 * react * scene.glow), 0, 1);
            drawUpper(ctx, width, height, glow);
            drawLower(ctx, width, height, glow);

            ctx.globalAlpha = glow; // down both sides
            ctx.drawImage(sideSprite, 0, 0);
            ctx.setTransform(-1, 0, 0, 1, width, 0);
            ctx.drawImage(sideSprite, 0, 0);
            ctx.setTransform(1, 0, 0, 1, 0, 0);

            const bokehCount = Math.floor(SLIDERS.bokehAmount * BOKEH);
            const swell = (0.08 + 0.2 * SLIDERS.bokehSize) * (1 + 0.45 * scene.bass * react);
            for (let i = 0; i < bokehCount; i++) {
                const p = scene.particles[i];
                const s = p.size * swell * unit;
                ctx.globalAlpha = Math.min(1, (0.5 + 0.4 * p.random) * (0.75 + 0.5 * scene.bass * react));
                ctx.drawImage(bokehSprite, middleX + p.x * unit - s / 2, middleY - p.y * unit - s / 2, s, s);
            }
            const sparkCount = Math.floor(SLIDERS.sparkleAmount * (PARTICLES - BOKEH));
            for (let i = BOKEH; i < BOKEH + sparkCount; i++) {
                const p = scene.particles[i];
                const s = p.size * 0.12 * unit;
                ctx.globalAlpha = 0.55 + 0.45 * p.random;
                ctx.drawImage(sparkSprite, middleX + p.x * unit - s / 2, middleY - p.y * unit - s / 2, s, s);
            }
            ctx.globalAlpha = 1;
        }

        return { draw, scene };
    }

    const api = { createSoda, createScene, bassLevel, gradientAt, HALF_H };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.Soda = api;
})(typeof window !== "undefined" ? window : globalThis);
