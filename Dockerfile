# One image for both containers: the website (nginx) and the upload server (node). See docker-compose.yml.

# The browser extension as a download
FROM --platform=$BUILDPLATFORM alpine AS extension
RUN apk add --no-cache zip
COPY extension /song-names-extension
RUN zip -qr /song-names-extension.zip song-names-extension

FROM nginx:alpine

RUN apk add --no-cache nodejs

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY upload-server.js sources.js auth.js genres.js genre-picker.js genre-markers.js mix-songs.js uploads.js find-genre.js rooms.js music-assistant.js music-address.js /srv/app/

# Only the files listed here are public. Songs, covers and settings.js come from the folder at runtime (see nginx.conf).
WORKDIR /srv/site
COPY index.html upload.html edit.html extension.html remote.html style.css ./
COPY logo.png embed/embed.gif embed/embed.mp4 ./
COPY --from=extension /song-names-extension.zip ./
COPY visualizer.js spacebar.js soda.js particles.js audio.js links.js share-song.js tab-share.js song-names.js genre-picker.js genre-markers.js mix-songs.js mix-lookup.js marker-editor.js mix-player.js mix-editor.js find-genre.js genre-vote.js admin.js tv.js remote.js qrcode.js music-address.js music-player.js sendspin.js sendspin-licenses.txt ./
COPY bg ./bg
COPY fonts ./fonts
