// Passes messages between the music tabs and the visualizer. Keeps nothing.
const [music, visualizer] = chrome.runtime.getManifest().content_scripts.map((item) => item.matches);

async function sendTo(url, message) {
    for (const tab of await chrome.tabs.query({ url })) {
        chrome.tabs.sendMessage(tab.id, message).catch(() => {}); // a tab from before the extension was installed
    }
}

chrome.runtime.onMessage.addListener((message, sender) => {
    if (message.type === "report") sendTo(music, message);
    if (message.type === "song" && message.song.playing !== false) {
        const playing = message.song.playing || sender.tab.audible === true;
        sendTo(visualizer, { type: "song", song: { ...message.song, playing, tab: sender.tab.id } });
    }
});
