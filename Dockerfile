# One image for both containers: the website (nginx) and the upload server (node). See docker-compose.yml.
FROM nginx:alpine

RUN apk add --no-cache nodejs

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY upload-server.js sources.js auth.js genres.js genre-picker.js /srv/app/

# Only the files listed here are public. Songs, covers and settings.js come from the folder at runtime (see nginx.conf).
WORKDIR /srv/site
COPY index.html upload.html edit.html style.css ./
COPY visualizer.js spacebar.js soda.js particles.js audio.js links.js tab-share.js song-names.js genre-picker.js genre-vote.js admin.js ./
COPY bg ./bg
COPY fonts ./fonts
