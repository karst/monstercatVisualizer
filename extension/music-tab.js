// Runs on the music sites. Reads what the site shows on your media keys, and nothing else on the page.
let last = "";

function read() {
    const data = navigator.mediaSession.metadata;
    if (!data || !data.title) return null;
    const state = navigator.mediaSession.playbackState;
    const sounding = [...document.querySelectorAll("audio, video")].some((item) => !item.paused && !item.muted);
    const covers = [...data.artwork].sort((a, b) => parseInt(b.sizes) - parseInt(a.sizes) || 0);
    return {
        title: data.title,
        artist: data.artist,
        cover: covers.length ? covers[0].src : "",
        site: location.hostname,
        // null: the site does not say
        playing: state === "paused" ? false : state === "playing" || sounding ? true : null
    };
}

function send(always) {
    const song = read();
    const now = JSON.stringify(song);
    if (!song || (!always && now === last)) return;
    last = now;
    chrome.runtime.sendMessage({ type: "song", song }).catch(() => {});
}

const timer = setInterval(() => {
    if (!chrome.runtime?.id) return clearInterval(timer); // the extension was updated or removed
    send(false);
}, 1000);
chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "report") send(true);
});
