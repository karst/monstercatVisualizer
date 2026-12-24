const container = document.getElementById("visualizer");

let frameRate = 120;
const cssSmooth = false;

if (cssSmooth && frameRate >= 60) {
    frameRate = 60;
}

if (container) {
    container.innerHTML = "";
    for (let x = 0; x < 63; x++) {
        if (cssSmooth) {
            container.innerHTML += `<div id="bar-${x}" class="bar" style="width: 2px; height: 17px; margin-top: 8px; background: white; transition: width ${(1000 / frameRate) / 1000}s ease, background 1s ease; box-shadow: 2px 2px 10px black;"></div>`;
        } else {
            container.innerHTML += `<div id="bar-${x}" class="bar" style="width: 2px; height: 17px; margin-top: 8px; background: white; transition: background 1s ease; box-shadow: 2px 2px 10px black;"></div>`;
        }
    }
}

let c = 0;

setInterval(() => {
    c = 0;
}, 1000 / frameRate);

let energyLow = 0;
let audioMotion = null;

// audioMotion bars that drive the particle speed (kick range)
const PARTICLE_BARS = [5, 7];

function readBarValue(bar) {
    if (!bar) return 0;
    if (Array.isArray(bar.value) && typeof bar.value[0] === "number" && Number.isFinite(bar.value[0])) {
        return bar.value[0];
    }
    if (typeof bar.value === "number" && Number.isFinite(bar.value)) {
        return bar.value;
    }
    if (typeof bar.energy === "number" && Number.isFinite(bar.energy)) {
        return bar.energy;
    }
    return 0;
}

function initAudioMotion() {
    const AnalyzerCtor = window.AudioMotionAnalyzer || (typeof AudioMotionAnalyzer !== "undefined" ? AudioMotionAnalyzer : null);
    const audioElement = document.getElementById("audio");

    if (!AnalyzerCtor || !audioElement || audioMotion) {
        return;
    }

    audioMotion = new AnalyzerCtor(
        null,
        {
            source: audioElement,
            useCanvas: false,
            linearAmplitude: true,
            maxDecibels: -23,
            minDecibels: -90,
            smoothing: 0.7,
            frequencyScale: "bark",
            onCanvasDraw: (instance) => {
                c++;
                if (c !== 1) return;

                const tempBars = instance.getBars();
                if (!Array.isArray(tempBars) || tempBars.length === 0) return;

                const idx4 = Math.min(PARTICLE_BARS[0], tempBars.length - 1);
                const idx5 = Math.min(PARTICLE_BARS[1], tempBars.length - 1);
                particleSpeed(Math.max(readBarValue(tempBars[idx4]), readBarValue(tempBars[idx5])) * 100);
            }
        }
    );

    window.audioMotion = audioMotion;
    startBars(audioMotion);
}

// Draws the bars with the SpaceBar calibration (spacebar.js), from its own tap on the audio.
function startBars(analyzer) {
    const audioCtx = analyzer.audioCtx;
    const spaceBar = SpaceBar.createSpaceBar(audioCtx.sampleRate);
    const tap = audioCtx.createAnalyser();
    tap.fftSize = spaceBar.fftSize;
    analyzer.connectedSources.forEach((source) => source.connect(tap));

    const samples = new Float32Array(tap.fftSize);
    const bars = Array.from(document.querySelectorAll("#visualizer .bar"));
    const shown = new Array(bars.length).fill("");
    let last = performance.now();

    function draw(now) {
        requestAnimationFrame(draw);
        const dt = Math.max(0, now - last) / 1000;
        last = now;

        tap.getFloatTimeDomainData(samples);
        const levels = spaceBar.update(samples, dt);

        // Even bars are the 32 points, odd bars the average of their neighbours
        bars.forEach((bar, i) => {
            const x = i >> 1;
            const level = i % 2 ? (levels[x] + levels[x + 1]) / 2 : levels[x];
            const width = `${SpaceBar.barLength(level).toFixed(1)}px`;
            if (width !== shown[i]) {
                shown[i] = width;
                bar.style.width = width;
            }
        });
    }
    requestAnimationFrame(draw);
}

window.addEventListener("audiomotion-ready", initAudioMotion);
document.addEventListener("DOMContentLoaded", () => {
    initAudioMotion();
    setTimeout(initAudioMotion, 150);
});

const audioEl = document.getElementById("audio");
if (audioEl) {
    audioEl.onplay = () => {
        console.log("Audio started playing");
        energyLow = 0;
    };
}

setInterval(() => {
    const a = document.getElementById("audio");
    if (!a || a.paused || a.currentTime < 10) {
        energyLow = 0;
        return;
    }

    if (audioMotion && audioMotion._energy && audioMotion._energy.val === 0) {
        energyLow++;
        console.log("Energy low: " + (10 - energyLow));
        if (energyLow > 10) {
            energyLow = 0;
            console.log("Energy too low, stopping song");
            if (typeof getSong === "function") {
                getSong();
            }
        }
    }
}, 100);

function changeColor(genre) {
    if (typeof settings !== "undefined" && settings.genreColorsActive) {
        const color = settings.genreColors[genre] || settings.genreColors.Default;
        document.querySelectorAll(".bar").forEach((bar) => {
            bar.style.background = color;
        });
    }

    if (typeof settings !== "undefined" && settings.genreColors) {
        particleColor = settings.genreColors[genre] || settings.genreColors.Default;
    }
}

function particleSpeed(percent) {
    percent = Math.max(0, Math.min(100, percent));
    if (typeof animationSpeed !== "undefined") {
        animationSpeed = (percent / 100) * 5 + 0.5;
    }
}