# monstercatVisualizer
An HTML/JS-based audio visualizer

This visualizer is intended to resemble the one in the official Monstercat videos.
The project [audioMotion-analyzer](https://github.com/hvianna/audioMotion-analyzer) is used for this.

This fork expands on [kaischallenberg's Monstercat Visualizer](https://github.com/kaischallenberg/monstercatVisualizer) to make it run in a docker server and allow for uploading of files directly without having to do any manual editing of code.

# Install
<<<<<<< Updated upstream
To get this running, you need a local web server. The easiest way to do this is with Visual Studio Code and the [Live Server extension](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer). Opening the HTML without a web server will cause Cors to have problems opening the songs.

Insert your songs into the `./audio/` folder, add a suitable cover image to `./cover/`, and adjust the `./settings.js` file.
=======
- Install Docker
- Clone this github repo into a folder
- Edit the password in `docker-compose.yml` (`LINE 19`)
- Run `docker compose up -d --build` in this folder.
- Browse to `http://localhost:8080` or whichever IP and port you are running this on.
>>>>>>> Stashed changes

# Preview
The videos below are not pre-rendered.

https://github.com/user-attachments/assets/37b08c23-96d1-4b92-b6e3-7c34084d86ed

You can also activate particles in the settings

https://github.com/user-attachments/assets/5a030c3d-f606-41e0-9d37-6a91ed12bfee

**Disclaimer: This version is not official and was not commissioned by Monstercat or the artists. It serves only as a learning project.**

