FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf

# Only the files listed here are public. Songs, covers and settings.js come from the folder at runtime (see nginx.conf).
WORKDIR /srv/site
COPY index.html upload.html edit.html style.css ./
COPY visualizer.js spacebar.js particles.js audio.js ./
COPY bg ./bg
COPY fonts ./fonts
