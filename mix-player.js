// While a mix plays: shows the song you hear, and the buttons to the previous and next song. The menu keeps the name of the mix.
(() => {
    "use strict";
    const { songsOf, songAt } = window.mixSongs;
    const EARLY = 0.3; // seconds: typing the name takes a moment
    const NO_COVER = "./cover/mcat.png";
    const el = (id) => document.getElementById(id);
    let mixOnScreen = null; // Audio of the mix that has been showing its songs
    let told = "";

    const now = () => heardTime() + EARLY;
    const isLive = () => tabShare.active || Boolean(window.liveSource);

    /** What belongs on screen: the song in the mix, or else the song itself. */
    function screenSong() {
        const songs = isLive() ? [] : songsOf(song);
        const current = songs[songAt(songs, now())];
        if (!current) return song;
        const cover = current.Cover ? { Cover: current.Cover, CoverLink: current.CoverLink } : { Cover: song.Cover, CoverLink: song.CoverLink };
        return { Artist: current.Artist, Title: current.Title, Additional: current.Additional || false, ...cover };
    }

    function jump(step) {
        const songs = songsOf(song);
        const index = songAt(songs, now());
        // Back goes to the start of this song first, like on a CD player
        const target = step < 0 && index >= 0 && now() - songs[index].Time > 3 ? index : index + step;
        if (target >= songs.length) return;
        audioEl.currentTime = target < 0 ? 0 : songs[target].Time;
        check();
    }
    el("mixPrevBtn").addEventListener("click", () => { jump(-1); el("mixPrevBtn").blur(); });
    el("mixNextBtn").addEventListener("click", () => { jump(1); el("mixNextBtn").blur(); });

    function check() {
        if (!song || !song.Audio) return;
        const hasSongs = !isLive() && songsOf(song).length > 0;
        el("mixPrevBtn").hidden = el("mixNextBtn").hidden = !hasSongs;
        // Also once more after the last song was removed, to put the name of the mix back
        if (!hasSongs && mixOnScreen !== song.Audio) return;
        const item = screenSong();
        const key = JSON.stringify([song.Audio, item]);
        if (key !== told) {
            told = key;
            document.dispatchEvent(new Event("mixsong"));
        }
        if (screenNames.busy) return; // the next check comes soon
        mixOnScreen = hasSongs ? song.Audio : null;
        screenNames.change(item, item.Cover || NO_COVER);
    }

    window.screenSong = screenSong;
    setInterval(check, 200);
    for (const name of ["songcolour", "livesource", "tabshare"]) document.addEventListener(name, check);
    audioEl.addEventListener("seeked", check);
})();
