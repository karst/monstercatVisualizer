// SpaceBar calibration: the bar maths of the FL Studio plugin "SpaceBar.zgeproj", ported to the browser.
//
// Part 1 (ADAPTER) turns the browser's audio samples into the 128 band levels FL Studio hands to the plugin.
//        Its three tables were fitted against an FL render; see docs/spacebar-calibration.md.
// Part 2 (step) is the plugin's own code with its own constants. Change a number there only if it changes in the plugin.
//
// Everything runs in fixed steps of 1/60 s, so the bars behave the same on every screen refresh rate.
(function (root) {
    "use strict";

    // ---- Plugin sliders (values saved in SpaceBar.zgeproj) ----
    const SLIDERS = {
        power: 0.3427, threshold: 0.55, ceiling: 0.74, peakSpread: 0.5, smoothing: 0.7,
        lowHz: 0.46092, highHz: 0.82848, trebleTilt: 0.4,
        eqSub: 0.49599, eqKick: 0.36, eqMids: 0.5, eqPresence: 0.4, contrast: 0.05
    };

    // ---- Plugin tables (32 points) ----
    const POINT_PX = [0, 1, 2, 3, 5, 7, 9, 10, 12, 14, 17, 20, 23, 28, 34, 41, 49, 60, 74, 96, 118, 140, 171, 200, 232, 260, 290, 325, 357, 388, 419, 450];
    const POINT_LN = [2.995730, 3.085790, 3.177300, 3.323920, 3.507720, 3.637890, 3.752460, 3.891050, 4.052020, 4.208140, 4.421910, 4.637520, 4.863620, 5.126750, 5.440590, 5.676830, 5.936550, 6.162620, 6.359960, 6.543700, 6.743450, 6.948010, 7.156770, 7.387310, 7.638530, 7.967320, 8.259260, 8.480530, 8.803390, 8.958150, 9.057420, 9.230970];
    const POINT_FQ = [3.401197, 3.526361, 3.637586, 3.784190, 3.912023, 4.060443, 4.277971, 4.495499, 4.826355, 5.043883, 5.261411, 5.365610, 5.583138, 5.800666, 6.018193, 6.235721, 6.453249, 6.670777, 6.888305, 7.105832, 7.323360, 7.540888, 7.758416, 7.975944, 8.193471, 8.410999, 8.628527, 8.846055, 9.063583, 9.281111, 9.498638, 9.716166];
    // Response table: level = A * (level * S) ^ B
    const RESP_A = [0.52, 0.63, 0.75, 1.438, 1.078, 1.092, 0.907, 1.388, 1.245, 1.010, 0.550, 0.851, 0.930, 0.452, 0.348, 0.410, 0.240, 0.271, 0.303, 0.793, 0.797, 0.269, 0.278, 0.389, 0.378, 0.467, 0.404, 0.592, 0.705, 0.730, 1.341, 5.759];
    const RESP_S = [1, 1, 1, 0.607, 0.772, 1.075, 0.891, 0.587, 0.494, 0.446, 0.435, 0.412, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.626, 0.507, 0.505, 0.517, 0.541, 0.612, 0.750, 0.872, 0.906, 0.850, 0.801];
    const RESP_B = [1, 1, 1, 0.688, 0.549, 0.712, 0.603, 0.706, 0.734, 0.637, 0.390, 0.647, 1.418, 1.311, 1.363, 1.550, 1.485, 1.125, 1.685, 0.892, 0.897, 0.843, 0.979, 1.037, 1.004, 0.891, 0.999, 1.049, 0.836, 0.745, 0.918, 1.276];

    // ---- Adapter tables (fitted, one value per point): FL level = OFFSET + SLOPE / 100 * (dB + 60) ----
    const FL_OFFSET = [0.1966, 0.1946, 0.1935, 0.2, 0.281, 0.35, 0.3558, 0.3599, 0.3528, 0.3665, 0.3802, 0.3824, 0.3936, 0.4186, 0.4042, 0.4214, 0.4275, 0.4717, 0.4844, 0.5091, 0.4917, 0.4727, 0.4867, 0.5164, 0.5217, 0.5423, 0.5851, 0.5846, 0.5986, 0.6296, 0.6358, 0.6221];
    const FL_SLOPE = [0.999, 0.992, 0.988, 1.012, 1.319, 1.287, 1.238, 1.331, 1.332, 1.345, 1.289, 1.326, 1.352, 1.421, 1.426, 1.464, 1.39, 1.392, 1.353, 1.237, 1.431, 1.729, 1.829, 1.892, 1.932, 1.952, 1.946, 1.843, 1.715, 1.528, 1.405, 1.382];
    const FL_OCTAVE = [-0.201, -0.22, -0.258, -0.318, -0.368, -0.143, -0.035, 0.017, -0.02, -0.027, -0.032, -0.039, -0.032, -0.011, 0.014, 0.016, -0.014, 0.025, 0.013, -0.007, -0.038, 0.046, 0.13, 0.205, 0.262, 0.28, 0.246, 0.203, 0.134, 0.086, 0.026, -0.029]; // small frequency correction

    const POINTS = 32;
    const BANDS = 128;
    const STEP_RATE = 60;
    const WINDOW_SECONDS = 6000 / 44100;
    const BAND_HALF_WIDTH = 0.026; // natural log of frequency
    const LN_LO = 1.6094379 + SLIDERS.lowHz * 6 * 0.6931472;
    const LN_HI = 8.2940496 + SLIDERS.highHz * 3 * 0.6931472;

    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

    // Position of every point in the band array
    const POINT_POS = POINT_FQ.map((ln) => clamp((ln - LN_LO) / (LN_HI - LN_LO) * (BANDS - 1), 0, BANDS - 1));

    // Spreads a per-point table over the 128 bands (linear, flat beyond the ends)
    function toBands(table) {
        return Float64Array.from({ length: BANDS }, (_, w) => {
            if (w <= POINT_POS[0]) return table[0];
            for (let x = 1; x < POINTS; x++) {
                if (w <= POINT_POS[x]) {
                    const f = (w - POINT_POS[x - 1]) / (POINT_POS[x] - POINT_POS[x - 1]);
                    return table[x - 1] * (1 - f) + table[x] * f;
                }
            }
            return table[POINTS - 1];
        });
    }

    // Equalizer gain per point (four sliders, log interpolated)
    const EQ_GAIN = POINT_LN.map((el) => {
        const g = [SLIDERS.eqSub, SLIDERS.eqKick, SLIDERS.eqMids, SLIDERS.eqPresence].map((s) => Math.pow(2, (s - 0.5) * 4));
        if (el >= 6.908) return g[3];
        if (el >= 5.991) return g[2] + (g[3] - g[2]) * (el - 5.991) / 0.917;
        if (el >= 4.007) return g[1] + (g[2] - g[1]) * (el - 4.007) / 1.984;
        if (el >= 3.258) return g[0] + (g[1] - g[0]) * (el - 3.258) / 0.749;
        return g[0];
    });

    /** In-place radix-2 FFT for a fixed power-of-two size. */
    function createFFT(size) {
        const cos = new Float64Array(size / 2);
        const sin = new Float64Array(size / 2);
        for (let i = 0; i < size / 2; i++) {
            cos[i] = Math.cos(2 * Math.PI * i / size);
            sin[i] = -Math.sin(2 * Math.PI * i / size);
        }
        return function fft(re, im) {
            for (let i = 1, j = 0; i < size; i++) {
                let bit = size >> 1;
                for (; j & bit; bit >>= 1) j ^= bit;
                j ^= bit;
                if (i < j) {
                    const r = re[i]; re[i] = re[j]; re[j] = r;
                    const m = im[i]; im[i] = im[j]; im[j] = m;
                }
            }
            for (let len = 2; len <= size; len <<= 1) {
                const half = len >> 1;
                const stride = size / len;
                for (let i = 0; i < size; i += len) {
                    for (let k = 0, t = 0; k < half; k++, t += stride) {
                        const a = i + k;
                        const b = a + half;
                        const r = re[b] * cos[t] - im[b] * sin[t];
                        const m = re[b] * sin[t] + im[b] * cos[t];
                        re[b] = re[a] - r; im[b] = im[a] - m;
                        re[a] += r; im[a] += m;
                    }
                }
            }
        };
    }

    /** Part 1: audio samples in, FL-style band levels out. */
    function createAdapter(sampleRate) {
        const winLen = Math.round(WINDOW_SECONDS * sampleRate);
        let fftSize = 8192;
        while (fftSize < winLen) fftSize *= 2;

        const fft = createFFT(fftSize);
        const re = new Float64Array(fftSize);
        const im = new Float64Array(fftSize);
        const mag = new Float64Array(fftSize / 2);
        const levels = new Float64Array(BANDS);
        const offset = toBands(FL_OFFSET);
        const slope = toBands(FL_SLOPE);
        const octave = toBands(FL_OCTAVE);

        const win = Float64Array.from({ length: winLen }, (_, i) => // Blackman, as the browser's analyser
            (0.42 - 0.5 * Math.cos(2 * Math.PI * i / winLen) + 0.08 * Math.cos(4 * Math.PI * i / winLen)) / winLen);

        const bands = Array.from({ length: BANDS }, (_, w) => {
            const ln = LN_LO + (LN_HI - LN_LO) * w / (BANDS - 1) + octave[w] * Math.LN2;
            const bin = Math.exp(ln) * fftSize / sampleRate;
            const centre = Math.min(bin, fftSize / 2 - 2);
            return {
                from: Math.ceil(bin * Math.exp(-BAND_HALF_WIDTH)),
                to: Math.min(Math.floor(bin * Math.exp(BAND_HALF_WIDTH)), fftSize / 2 - 1),
                i: Math.floor(centre),
                f: centre - Math.floor(centre)
            };
        });

        let gainDb = 0; // evens out quiet and loud songs, see setGain

        // `end` is the index just after the newest sample to use
        function analyse(samples, end) {
            const start = end - winLen;
            re.fill(0);
            im.fill(0);
            for (let i = 0; i < winLen; i++) re[i] = (samples[start + i] || 0) * win[i];
            fft(re, im);
            for (let i = 0; i < mag.length; i++) mag[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);

            for (let w = 0; w < BANDS; w++) {
                const b = bands[w];
                let v;
                if (b.to >= b.from) {
                    let sum = 0;
                    for (let i = b.from; i <= b.to; i++) sum += mag[i] * mag[i];
                    v = Math.sqrt(sum / (b.to - b.from + 1));
                } else {
                    v = mag[b.i] * (1 - b.f) + mag[b.i + 1] * b.f;
                }
                const db = 20 * Math.log10(v + 1e-9) + gainDb;
                const level = offset[w] + slope[w] / 100 * (db + 60);
                levels[w] = level > 0 ? Math.min(level, 4) : 0; // also catches NaN, which would stick in the smoothing
            }
            return levels;
        }

        // Kick level (0-1) that drives the particle speed: the louder of 33 and 38 Hz, on a scale from -90 to -23 dB
        const kickBins = [33, 38].map((hz) => Math.round(hz * fftSize / sampleRate));
        const kickMin = Math.pow(10, -90 / 20);
        const kickMax = Math.pow(10, -23 / 20);
        const kick = () => clamp((Math.max(...kickBins.map((i) => mag[i])) - kickMin) / (kickMax - kickMin), 0, 1);

        return { analyse, kick, setGain: (db) => { gainDb = db; }, fftSize, winLen };
    }

    /** Part 2: the plugin. Call step() once per 1/60 s; it returns the 32 point levels (0-1, before the Ceiling). */
    function createPlugin() {
        const sm = new Float64Array(BANDS);
        const work = new Float64Array(BANDS);
        const val = new Float64Array(POINTS);
        const copy = new Float64Array(POINTS);
        const slow = new Float64Array(POINTS);
        const smooth1 = new Float64Array(POINTS);
        const smooth2 = new Float64Array(POINTS);

        const s = SLIDERS.smoothing;
        const k = s;
        const kHi = clamp(s + 0.17, 0, 0.97);
        const kAt = clamp(s + 0.02, 0, 0.97);
        const kFast = clamp(s - 0.15, 0, 0.97);

        const tilt = (SLIDERS.trebleTilt - 0.5) * 2;
        const tiltP = Math.max(0, tilt);
        const tiltK = 11.6 * tiltP;
        const tiltF = 0.146 * tiltP;
        const tiltBoost = tilt < 0 ? -tilt * 3 : 0;
        const gain = 0.25 * Math.pow(2, SLIDERS.power * 8) * clamp(SLIDERS.power * 20, 0, 1);
        const contrast = 1 + SLIDERS.contrast * 4;
        const spread = SLIDERS.peakSpread * 2;

        const lerp = (i, f) => work[i] * (1 - f) + work[Math.min(i + 1, BANDS - 1)] * f;

        function readPoint(x) {
            const a = POINT_POS[x];
            const i0 = Math.floor(a);
            const wide = x < 31 && POINT_PX[x + 1] - POINT_PX[x] > 5;
            let pv = lerp(i0, a - i0);
            if (wide) {
                for (let m = Math.ceil(a); m < POINT_POS[x + 1]; m++) pv = Math.max(pv, work[m]);
            }

            // Soft edges: a quarter of a window past both ends, at half weight
            const prev = x > 0 ? POINT_POS[x - 1] : a;
            let winEnd = a;
            let hiLen = 0;
            if (wide) {
                winEnd = POINT_POS[x + 1];
                hiLen = x < 30 ? POINT_POS[x + 2] - winEnd : 0;
            } else if (x < 31) {
                hiLen = POINT_POS[x + 1] - a;
            }
            const lo = a - 0.25 * (a - prev);
            const hi = winEnd + 0.25 * hiLen;
            let edge = 0;
            if (lo < a) {
                const e0 = Math.floor(lo);
                edge = lerp(e0, lo - e0);
                for (let m = e0 + 1; m < a; m++) edge = Math.max(edge, work[m]);
            }
            if (hi > winEnd) {
                const h0 = Math.min(Math.floor(hi), BANDS - 1);
                edge = Math.max(edge, lerp(h0, hi - h0));
                for (let m = Math.floor(winEnd) + 1; m <= h0; m++) edge = Math.max(edge, work[m]);
            }
            return Math.max(pv, edge * 0.5);
        }

        function step(levels) {
            // 1-2) Threshold, Contrast, Treble Tilt, smoothing, Power
            for (let w = 0; w < BANDS; w++) {
                let v = Math.max(0, (Math.abs(levels[w]) - SLIDERS.threshold) / (1 - SLIDERS.threshold));
                if (v > 0) v = Math.pow(v, contrast);
                const pos = w / (BANDS - 1);
                v *= (tiltF + (1 - tiltF) * Math.exp(-tiltK * pos)) * (1 + tiltBoost * pos);
                const hw = clamp((pos - 0.05) / 0.25, 0, 1);
                let target = kHi;
                if (v >= sm[w]) target = v > sm[w] * 1.8 + 0.03 ? kFast : kAt;
                const kd = k + (target - k) * hw;
                sm[w] = sm[w] * kd + v * (1 - kd);
                work[w] = Math.min(64, sm[w] * gain);
            }

            // 3) 32 points, equalizer, response table
            for (let x = 0; x < POINTS; x++) {
                let v = Math.min(64, readPoint(x) * EQ_GAIN[x]);
                if (x === 11) v = Math.min(1, v);
                if (v > 0) v = RESP_A[x] * Math.pow(v * RESP_S[x], RESP_B[x]);
                val[x] = Math.min(1, v);
            }

            // 3c2) Sub leak
            for (let x = 6; x < 11; x++) {
                const leak = Math.max(val[4] * Math.pow(0.9, x - 4), val[5] * Math.pow(0.9, x - 5));
                val[x] = Math.max(0, val[x] - 0.25 * leak);
            }

            // 3d) Structure boost
            copy.set(val);
            for (let x = 6; x < POINTS; x++) {
                if (copy[x] <= 0) continue;
                let sum = 0;
                let count = 0;
                for (let j = x - 4; j <= Math.min(x + 4, POINTS - 1); j++) {
                    if (j !== x) { sum += copy[j]; count++; }
                }
                val[x] = Math.min(1, copy[x] * Math.pow(copy[x] / (sum / count + 0.04), 0.4) * 0.85);
            }

            // 3e) Transient lift
            for (let x = 6; x < POINTS; x++) {
                const v = val[x];
                const lift = v - slow[x];
                slow[x] = slow[x] * 0.9 + v * (1 - 0.9);
                if (lift > 0.06) val[x] = Math.min(1, v + (lift - 0.06) * 0.65);
            }

            // 3f) Smoothing per point (point 11, the snare, is tracked but not replaced)
            for (let x = 9; x < 28; x++) {
                const v = val[x];
                const c = smooth1[x];
                const f = v > c ? (v - c > 0.15 ? 0 : 0.5) : 0.7;
                smooth1[x] = c * f + v * (1 - f);
                if (x !== 11) val[x] = smooth1[x];
            }

            // 4) Peak spread, in place
            for (let x = 0; x < POINTS; x++) {
                for (let y = 1; y < 7; y++) {
                    for (const n of [x + y, x - y]) {
                        if (n >= 0 && n < POINTS && val[x] > val[n]) {
                            val[n] = Math.min(1, val[n] + val[x] / (5 * y) * spread);
                        }
                    }
                }
            }

            // 3g) Second smoothing
            for (let x = 7; x < POINTS; x++) {
                const rise = x > 20 ? 0.85 : x > 11 ? 0.78 : 0.65;
                const fall = x > 20 ? 0.68 : x > 11 ? 0.60 : 0.45;
                const f = val[x] > smooth2[x] ? rise : fall;
                smooth2[x] = smooth2[x] * f + val[x] * (1 - f);
                if (x !== 11) val[x] = smooth2[x];
            }
            return val;
        }

        return { step };
    }

    /** Adapter + plugin + fixed 60 Hz clock. */
    function createSpaceBar(sampleRate) {
        const adapter = createAdapter(sampleRate);
        const plugin = createPlugin();
        const older = new Float64Array(POINTS);
        const newer = new Float64Array(POINTS);
        const shown = new Float64Array(POINTS);
        let debt = 0; // seconds of audio not yet turned into a step
        let kickLevel = 0;
        let bands = new Float64Array(BANDS);

        // samples: the most recent audio, newest last. dt: seconds since the previous call.
        // age: how many seconds before the newest sample "now" is.
        function update(samples, dt, age = 0) {
            debt = Math.min(debt + dt, 0.25);
            while (debt >= 1 / STEP_RATE) {
                debt -= 1 / STEP_RATE;
                const end = Math.max(adapter.winLen, samples.length - Math.round((debt + age) * sampleRate));
                older.set(newer);
                bands = adapter.analyse(samples, Math.min(end, samples.length));
                newer.set(plugin.step(bands));
                kickLevel = kickLevel * 0.7 + adapter.kick() * 0.3;
            }
            const f = debt * STEP_RATE;
            for (let x = 0; x < POINTS; x++) shown[x] = older[x] * (1 - f) + newer[x] * f;
            return shown;
        }

        // setGain: analyse the song as if it were this many dB louder. The sound itself does not change.
        // bands: the 128 levels FL Studio would hand to a plugin.
        return { update, kick: () => kickLevel, bands: () => bands, setGain: adapter.setGain, fftSize: adapter.fftSize };
    }

    // Bar length in px for a level: the plugin's Ceiling, floor thickness and height scale at 25 px per bar
    const BAR_PITCH = 25;
    const BAR_COUNT = 63;
    function barLength(level) {
        return (Math.min(1, level) * SLIDERS.ceiling + 0.005335) * 0.646 * (BAR_PITCH * BAR_COUNT / 2);
    }

    const api = { createSpaceBar, createAdapter, createPlugin, barLength, POINTS };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.SpaceBar = api;
})(typeof window !== "undefined" ? window : globalThis);
