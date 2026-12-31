# monstercatVisualizer
An HTML/JS-based audio visualizer

This visualizer is intended to resemble the one in the official Monstercat videos.
It draws on a single canvas and uses the browser's Web Audio API.

This fork expands on [kaischallenberg's Monstercat Visualizer](https://github.com/kaischallenberg/monstercatVisualizer) to make it run in a docker server and allow for uploading of files directly without having to do any manual editing of code.

The bars use the calibration of the SpaceBar plugin from [FLMonsterStars](https://github.com/karst/FLMonsterStars), see [docs/spacebar-calibration.md](docs/spacebar-calibration.md).

There are two backgrounds, switched in the menu: *Stars*, and *Soda*, a port of the Fizzualizer plugin from the same project.

# Songs
- **Upload Track**: stores the song on your server (admin), up to 1 GB. Large files are sent in pieces.
- **Admin**: log in with the upload password to see Upload Track, Edit / Delete and "Add for everyone". You stay logged in for 30 days in that browser. After 5 wrong passwords a visitor has to wait 15 minutes.
- **Play from link**: plays a Google Drive, Dropbox or direct link. The song is not stored on the server. Links are remembered in your own browser, or added for everyone by an admin. Share the file as "Anyone with the link".
- **Share song** next to the track list copies a link that opens the visualizer with the song that is playing (on a phone it opens the share menu). It works for songs in the list and songs from a link. Everything is in the link itself; the server stores nothing. The link also holds the address of the song file, so whoever gets it can open that too. The song is not added to the links of the receiver, unless they press *Save to My links*.
- **Share a tab**: visualizes the sound of another browser tab, such as Spotify or YouTube. The button only shows in browsers that can do this (Chrome and Edge on a computer), and the site has to run on https or localhost. Type the names yourself, or paste "Artist - Title". The sound stays in your browser. With the small browser extension in [extension](extension), which visitors can download from `/extension.html`, the names and covers appear by themselves.
- **Edit** next to the track list appears while one of your own links plays. It changes or removes the song in your browser.
- Artist, title and cover come from the file. A missing cover is looked up on MusicBrainz / Cover Art Archive and iTunes. You can also paste a link to your own cover; it is cropped to a square.
- **Genre** in the menu shows the song that is playing in the colour of another genre, only for you. *Place vote* sends it in as the right genre. Three matching votes change it for everyone. A choice by the admin is final, until the admin presses *Allow votes*.
- New songs get a genre from earlier votes for that song, then from the Monstercat and NCS wikis on Fandom, then from other songs of the artist, then from MusicBrainz and iTunes. Electronic music without a known subgenre becomes *Electronic*. Votes are kept in `genre-votes.json`, without addresses of visitors.
- **Switches** next to the genre opens a drawer that lets a song go on in the colour of another genre, or in your own colour, from a certain moment. The fade is done exactly on that moment and takes 1 second, or anything from 0 to 10. The start of the song is always there, without a fade. You can add as many as you like. The admin saves them for everyone; for your own links they are kept in your browser. *Share song* sends them along. A shared tab and Music Assistant do not have them.
- **Mixes**: a file of 15 minutes or longer counts as a mix; the checkbox *This is a mix* changes that, when uploading and in Edit. A mix gets a **Songs** button. Paste a tracklist there (also one copied from YouTube) or add songs one by one. The screen then shows the song you hear, with its own cover, in the colour of its genre. *No switch* leaves the colour alone. Saving works like the genre switches.
- **RGB** in the genre list is a colour wheel that turns around the middle of the bars, so you see its top half. **RGB Pastel** is the same in soft colours. They work like a genre, also as a switch in a song.
- A song without a cover shows the logo (`logo.png`) in the colour of its genre.
- Every genre has its own colour. Choose *Custom colour* in the genre list to give a song its own, as a code like `#FF8800`.

# Install
- Install Docker
- Clone this github repo into a folder
- Copy `.env.example` to `.env` and put your upload password in it
- Run `docker compose up -d` in this folder.
- To update, run `docker compose up -d --pull always`. Your songs, covers and settings stay in the folder.
- Browse to `http://localhost:8080` or whichever IP and port you are running this on.

# Preview
The videos below are not pre-rendered.

https://github.com/user-attachments/assets/37b08c23-96d1-4b92-b6e3-7c34084d86ed

You can also activate particles in the settings

https://github.com/user-attachments/assets/5a030c3d-f606-41e0-9d37-6a91ed12bfee

**Disclaimer: This version is not official and was not commissioned by Monstercat or the artists. It serves only as a learning project.**

## TV mode
Open `/tv` on a TV and press OK. Scan the code with a phone (or open `/remote` and type the five letters) to choose songs, volume, genre and background. The TV plays the music itself. Phones and TV talk through the server ([rooms.js](rooms.js)), which stores nothing. Do not run more than one upload server behind the same site, because the connections are kept in memory.

The QR codes are drawn by [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT licence).

## Music Assistant / Home Assistant
Anyone can let the visualizer play along with their own [Music Assistant](https://www.music-assistant.io), over [Sendspin](https://www.sendspin-audio.com): in time with the other Sendspin players, and with the song name and cover. Press **Music Assistant**, fill in its IP address and allow access to the local network. Then choose "Monstercat Visualizer" as the player in Music Assistant. The address is only kept in that browser, and the browser connects directly: the music does not go through the server. Artist and title do, to find the genre. In TV mode the phone passes the address to the TV through the server, which does not save it.

This works in Chrome and Edge (142 or newer) on a computer or Android. Safari and Firefox do not let a secure site connect to a device at home, so the button is hidden there.

For the admin there is a second way, for browsers that cannot do this, such as many TVs: the server passes the connection to the admin's Music Assistant on (port 8927). Only the admin, and a TV the admin chose on the `/remote` page, can use that. A reverse proxy in front of the site has to pass WebSockets on for this. `sendspin.js` is made from [vendor/sendspin-entry.js](vendor/sendspin-entry.js).

## Preview in chat apps
A link to any page of the site shows a moving picture in Discord and Telegram; `nginx.conf` adds the tags to every page. It is drawn by [embed/source.html](embed/source.html); `python3 embed/make.py` turns it into `embed.gif` and `embed.mp4`.
