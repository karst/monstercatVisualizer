let first = false;
const container = document.getElementById("visualizer");

const smoothWidth = 7;
const smoothDivi = 5;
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

const BAR_INDICES = [
    0, 1, 2, 3, 5, 7, 9, 10, 12, 14, 17, 20, 23, 28, 34, 41,
    49, 60, 74, 96, 118, 140, 171, 200, 232, 260, 290, 325, 357, 388, 419, 450
];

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

                if (!first) {
                    console.log(tempBars);
                    first = true;
                }

                const idx4 = Math.min(BAR_INDICES[4], tempBars.length - 1);
                const idx5 = Math.min(BAR_INDICES[5], tempBars.length - 1);
                particleSpeed(Math.max(readBarValue(tempBars[idx4]), readBarValue(tempBars[idx5])) * 100);

                // Keep BAR_INDICES intact and write per-frame amplitudes into a separate array
                const levels = new Array(BAR_INDICES.length).fill(0);

                for (let x = 0; x < BAR_INDICES.length; x++) {
                    const start = Math.min(BAR_INDICES[x], tempBars.length - 1);
                    const next = x + 1 < BAR_INDICES.length
                        ? Math.min(BAR_INDICES[x + 1], tempBars.length)
                        : Math.min(start + 1, tempBars.length);

                    if ((next - start) > 5) {
                        let max = 0;
                        for (let y = start; y < next; y++) {
                            const val = readBarValue(tempBars[y]);
                            if (val >= max) {
                                max = val;
                            }
                        }
                        levels[x] = max;
                    } else {
                        levels[x] = readBarValue(tempBars[start]);
                    }
                }

                const smoothed = [...levels];
                for (let x = 0; x < smoothed.length; x++) {
                    for (let y = 1; y < smoothWidth; y++) {
                        if (smoothed[x + y] !== undefined && levels[x] > smoothed[x + y]) {
                            smoothed[x + y] = Math.min(1, smoothed[x + y] + levels[x] / (smoothDivi * y));
                        }

                        if (smoothed[x - y] !== undefined && levels[x] > smoothed[x - y]) {
                            smoothed[x - y] = Math.min(1, smoothed[x - y] + levels[x] / (smoothDivi * y));
                        }
                    }
                }

                for (let x = 0; x < smoothed.length; x++) {
                    const leftBar = document.getElementById(`bar-${x * 2}`);
                    if (leftBar) {
                        leftBar.style.width = `${smoothed[x] * 375 + 2}px`;
                    }
                    if (x !== smoothed.length - 1) {
                        const rightBar = document.getElementById(`bar-${x * 2 + 1}`);
                        if (rightBar) {
                            rightBar.style.width = `${((smoothed[x] + smoothed[x + 1]) / 2) * 375 + 2}px`;
                        }
                    }
                }
            }
        }
    );

    window.audioMotion = audioMotion;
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