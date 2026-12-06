# bean/back

Your face becomes pixels; your expressions make pixel beans answer. Up to four people at once.
Web version of the TouchDesigner prototype in *Design Beyond Mediums* (Siyu Yang, 2026).

## Run it
- **Online:** open the GitHub Pages link, click *start camera + mic*, allow both.
- **Offline (no internet):** double-click `start.command` (Mac). It starts a local server and opens Chrome.
  Everything it needs (MediaPipe, models, fonts, beans) is in this folder.
- Opening `index.html` directly also works, but then it loads MediaPipe from the internet.

## How a round works
1. **Idle** — "smile at me". Someone smiles for half a second to start a round.
2. **Live** — each face gets a bracket, a number and its own beans:
   smile (more smile, more beans), wink, pout, frown, open mouth (one big bean), talk (bubbles), blank (the grid melts).
3. **End** — click **done**, press **space**, or everyone leaves for 5 s.
4. **Summary** — total beans, beans per face, counts by expression. Locked for 10 s, then back to idle.

## Keys
- `F` fullscreen · `space` end the round · `D` tuning panel
- On a phone: portrait layout with a bottom bar — **done** · **tune** · **full** (full is hidden on iPhone, which has no page fullscreen)

## Tuning panel (D)
Live readout of every face's values, plus sliders for each threshold, pixel size and timings.
Changes save in this browser. *reset to defaults* restores `config.js`.

## Files
- `index.html`, `style.css` — page and look (book palette, Jost + IBM Plex Mono)
- `main.js` — detection, state machine, beans, drawing
- `config.js` — default thresholds and timings
- `beans/` — the seven bean PNGs · `lib/` — MediaPipe · `models/` — face + segmentation models · `fonts/` · `qr/` — QR codes to the live site
