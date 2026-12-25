// The official Sendspin player (https://github.com/Sendspin/sendspin-js), playing through the visualizer instead of
// straight to the speakers: the bars need the same sound, and the visualizer delays sound a little to match them.
//
// Makes sendspin.js:
//   npm i @sendspin/sendspin-js@6.1.0 esbuild
//   npx esbuild vendor/sendspin-entry.js --bundle --minify --format=esm --outfile=sendspin.js
import { SendspinPlayer } from "@sendspin/sendspin-js";

/** output: { context, node, delay() } - where the sound goes, and how many seconds pass there before it is heard. */
export function createPlayer(config, output) {
    // The volume is set by the visualizer, so that the bars do not shrink when the music is softer
    const player = new SendspinPlayer({ ...config, useHardwareVolume: true });
    const scheduler = player.scheduler;
    scheduler.outputMode = "direct";
    scheduler.initAudioContext = function () {
        if (this.audioContext) return;
        this.audioContext = output.context;
        this.gainNode = output.node;
        if (this.usesRecorrectionMonitor) this.recorrectionMonitor.start();
    };
    scheduler.close = scheduler.stop; // the sound engine belongs to the visualizer
    const timeOf = scheduler.computeTargetPlaybackTime;
    scheduler.computeTargetPlaybackTime = function (...args) {
        return timeOf.apply(this, args) - output.delay();
    };
    return player;
}
