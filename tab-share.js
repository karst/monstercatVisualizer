// "Share a tab": the visualizer listens to the sound of another browser tab. Nothing is recorded or sent anywhere.
// Works in Chrome and Edge on a computer; other browsers do not share the sound of a tab.
(() => {
    "use strict";
    const button = document.getElementById("shareTabBtn");
    const media = navigator.mediaDevices;
    const supported = Boolean(media && media.getDisplayMedia && media.getSupportedConstraints().suppressLocalAudioPlayback);
    let stream = null;
    let count = 0;

    const tabShare = {
        get active() { return stream !== null; },
        /** A new code for every song, so votes and searches know it is another one. */
        newId: () => `tab:${++count}`,
        isTab: (audio) => /^tab:/.test(audio || "")
    };
    window.tabShare = tabShare;

    function changed() {
        button.textContent = stream ? "Stop sharing" : "Share a tab";
        document.dispatchEvent(new Event("tabshare"));
    }

    function stop() {
        if (!stream) return;
        const old = stream;
        stream = null;
        old.getTracks().forEach((track) => track.stop());
        player.disconnectStream();
        changed();
    }

    async function choose() {
        const options = {
            video: { frameRate: { max: 1 }, width: { max: 320 } }, // a picture is required, but not used
            audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
            selfBrowserSurface: "exclude",
            surfaceSwitching: "include",
            systemAudio: "include"
        };
        if (window.CaptureController && CaptureController.prototype.setFocusBehavior) {
            options.controller = new CaptureController();
        }
        const picked = media.getDisplayMedia(options);
        try { options.controller.setFocusBehavior("focus-capturing-application"); } catch (_) { /* the browser shows the other tab */ }
        return picked;
    }

    async function start() {
        const say = window.linkPanel.say;
        if (!supported) {
            window.linkPanel.message("Sharing a tab only works in Chrome or Edge on a computer. Other browsers do not pass on the sound.", true);
            return;
        }
        window.linkPanel.message("Choose the tab with the music and leave \"Also share tab audio\" on.");
        let picked;
        try {
            picked = await choose();
        } catch (err) {
            say(err.name === "NotAllowedError" ? "No tab was shared." : `The tab could not be shared (${err.message}).`, true);
            return;
        }
        const track = picked.getAudioTracks()[0];
        if (!track) {
            picked.getTracks().forEach((item) => item.stop());
            say("No sound came with that. Try again, choose a tab, and turn on \"Also share tab audio\".", true);
            return;
        }

        // The song that was playing makes room
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
        stream = picked;
        track.addEventListener("ended", stop); // "Stop sharing" in the browser's own bar
        // When the browser keeps the tab itself silent, its sound comes from here, in time with the bars
        player.connectStream(picked, track.getSettings().suppressLocalAudioPlayback === true);

        song = { Artist: "Shared tab", Title: "", Additional: false, Audio: tabShare.newId(), Cover: "./cover/mcat.png", Genre: "Default" };
        showSong();
        switchCover(song.Cover);
        changed();
        window.linkPanel.editTab();
    }

    button.addEventListener("click", () => {
        button.blur();
        if (stream) stop();
        else start();
    });
    audioEl.addEventListener("loadstart", stop); // another song was chosen
})();
