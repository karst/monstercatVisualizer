# Genre switch markers: plan

Spec: `../specs/2026-12-29-genre-markers-design.md`. Song entries get `Markers: [{ Time, Fade, Genre, Color? }]`, left out when empty.

1. `genre-markers.js` (page and server) + `test/genre-markers.test.js`: `cleanMarkers`, `markerAt`, `mixAt`, `packMarkers`, `unpackMarkers`.
2. Server: `POST /api/markers` for the admin; edit, vote and link updates keep markers. Tests in `test/markers-server.test.js`.
3. Drawing: `changeColor(song)`, colour from the audible time each frame; stars and soda take that colour directly.
4. Carrying along: share links, My links, TV mode, phone remote.
5. `marker-editor.js`: menu panel, ticks on the timeline, "now" label.
6. Dockerfile, nginx, CI, README. Browser check with a generated song.

**Review focus:** markers closer together than their fade; seeking past several markers; damaged or hostile markers from a link; the list refresh while an admin has unsaved markers; editing other details of a song must not drop its markers.
