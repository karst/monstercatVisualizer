// Runs on the visualizer. Hands the song names to the page, and passes on its question for them.
chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "song") window.postMessage({ from: "song-names", song: message.song }, location.origin);
});
window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== location.origin || event.data?.to !== "song-names") return;
    if (chrome.runtime?.id) chrome.runtime.sendMessage({ type: "report" }).catch(() => {});
});
