# One image for both containers: the website (nginx) and the upload server (node). See docker-compose.yml.
FROM nginx:alpine

RUN apk add --no-cache nodejs

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY upload-server.js sources.js /srv/app/

# Only the files listed here are public. Songs, covers and settings.js come from the folder at runtime (see nginx.conf).
WORKDIR /srv/site
COPY index.html upload.html edit.html style.css ./
COPY visualizer.js spacebar.js particles.js audio.js links.js genre-picker.js ./
COPY bg ./bg
COPY fonts ./fonts
