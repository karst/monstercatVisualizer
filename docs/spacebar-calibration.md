# SpaceBar calibration

The bars use the maths of the FL Studio plugin `SpaceBar.zgeproj` (repo `karst/FLMonsterStars`), ported in `spacebar.js`.

- **Plugin part (`createPlugin`)**: the plugin's own steps, tables and saved slider values, unchanged. If the plugin changes, copy the new numbers here.
- **Adapter part (`createAdapter`)**: turns browser audio into the 128 band levels FL gives the plugin. FL's own spectrum code is not public, so `FL_OFFSET`, `FL_SLOPE` and `FL_OCTAVE` were fitted.

## How the adapter was fitted

Source: a 1080p60 FL render of "Stonebank - The Government" with lossless audio. All 63 bar heights were measured in every frame.
Fitted on 0:12-0:22, 0:30-0:50, 1:02-1:14 and 1:22-1:52. Tested on 2:05-3:42.

| Compared with the FL render | Average error | Typical (median) error | Correlation |
|---|---|---|---|
| Previous web bars, in Chrome | 39.8 px | 26.1 px | 0.65 |
| SpaceBar port, in Chrome | 8.9 px | 5.2 px | 0.97 |

A full bar is about 379 px. The Chrome figures cover 2:03-2:55. Window settings were chosen on 0:30-0:55. Only this one song was measured.

## Good to know

- The maths runs at a fixed 60 steps per second, so refresh rate does not change the movement.
- Bar frequencies no longer depend on the browser window width.
- The particle speed follows the kick level (33 and 38 Hz) from the same spectrum, on the scale audioMotion used before.
- Bars and particles share one canvas and one loop (`visualizer.js`). If a device cannot keep up, the canvas resolution goes down in steps.
- The audible sound is held back by up to 0.1 s (`SYNC_SECONDS`), because the bars need that time to react. Raise it if the bars trail the beat, lower it if they are early.
- Tests: `node --test test/spacebar.test.js`
- Every song is measured once per browser and analysed at the loudness of the calibration song (`REFERENCE_LEVEL`), so quieter songs fill the bars too. This replaces adjusting the Power slider per song. The sound itself does not change.
