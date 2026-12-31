# Mixes

**Why:** a mix is one long file with many songs. The screen should show the song you hear, in the colour of its genre.

**Behaviour (approved 2026-12-31)**
- "This is a mix" is a checkbox when uploading, in Edit / Delete and in Edit for your own links. It ticks itself from 15 minutes. Shorter files can be ticked and longer ones unticked. Only mixes get the Songs button, so other songs keep the same menu.
- The Songs drawer has a time, a name and a genre per song. A tracklist can be pasted.
- A genre on a song is a genre switch at its start, with a fade of 1 second. It moves and goes away with the song. "No switch" turns it off. The song at 0:00 has the genre of the mix itself. Other switches can still be added by hand, and win at the same moment.
- Names and covers of songs are looked up by themselves; without a cover the one of the mix is used.
- Big text and cover: the current song. The menu: the mix.
- Saving is the same as for genre switches. Visitors can see the list of a shared mix and jump to a song.
- Uploads go up to 1 GB, in pieces.

**Approach:** songs on the entry itself (`Mix`, `Songs`), next to `Markers`. The switches of songs are worked out when needed and never stored, so they cannot get out of step.
