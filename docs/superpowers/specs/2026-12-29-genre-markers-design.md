# Genre switch markers

**Why:** some songs switch style halfway. The colour should follow, and be fully switched on the marked spot.

**Behaviour (approved 2026-12-29)**
- 0:00 is always a marker: the genre (or custom colour) of the song itself. Its time and its 0.00 s transition are fixed, so a new song starts in its own colour at once.
- Any number of markers after that. Each has a time, a genre or custom colour, and a fade of 0-10 s (default 1 s). The fade *ends* on the marker.
- A fade never starts before the previous marker. After skipping through a song the colour is right immediately.
- Bars, stars (also those already on screen), soda, the menu and the phone remote follow along.
- Votes stay about the genre at 0:00.
- Shared songs: only the admin, saved for everyone. My links: the visitor, in that browser. Songs opened from a share link: until the page closes, or saved with *Save to My links*.
- *Share song* links include the markers. Shared tabs and Music Assistant have no markers.

**Approaches:** (1) markers on the song entry itself, next to `Color` - chosen, because saving, sharing, updating and TV mode already pass that entry around; (2) a separate marker file per song - needs its own loading and syncing. (3) colour computed from the playing time every frame - chosen for drawing, over timers, which go wrong after seeking and pausing.

**Not now:** markers from visitors on shared songs, with votes like SponsorBlock.
