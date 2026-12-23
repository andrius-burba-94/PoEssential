# The tour's videos

The tour (`src/renderer/tour.js`) shows five short videos, one set per game. They live in
`src/renderer/tour/<game>/` as `<name>.mp4` with a `<name>.jpg` poster, and ship with the app.
This folder makes them. Nothing here is part of the app.

| Video | What it shows | Length |
|---|---|---|
| `check` | Hover an item, press the hotkey, read Keep or Skip | 15 s |
| `guide` | Paste a guide link, see its gear, pick the stage | 15 s |
| `pob` | Import the character in Path of Building, save, add it in PoEssential | 32 s |
| `targets` | Item targets: a slot, must or nice, a number, your own list | 15 s |
| `more` | Passive tree: try a passive. Loot filter: a stricter filter hides more, create it | 15 s |

The project README shows four more, made the same way but for Path of Exile 2 only, and not
shipped with the app: they land in `docs/videos/` (`render.mjs` puts each video marked
`readme: true` there).

| Video | What it shows | Length |
|---|---|---|
| `tree` | Passive tree: try a passive, see the numbers, then both trees side by side | 15 s |
| `gap` | Guide gap: what to fix first, what each fix is worth, damage or defence | 15 s |
| `patch` | Patch impact: what the game update did to your build, change by change | 15 s |
| `filter` | Loot filter: both halves, similar bases, the look, a stricter filter, create it | 15 s |

The README plays a video only when it was uploaded through GitHub's own editor (see `VIDEOS` in
`scripts/make-readme.mjs`): after a new render, upload the changed files there again.

## How they're made

The videos are [HyperFrames](https://hyperframes.heygen.com) compositions (HTML rendered to
video, frame by frame, so every render is the same). The screens in them are the real windows:

1. **`capture.mjs`** films the pictures. It opens the design preview (`npm run preview`'s pages
   with their mock data; item pictures come from the games' image servers, so it needs the
   internet) in Electron, clicks through each video's steps and
   saves every screen at 3× with the positions of the buttons the cursor will visit.
   Path of Building and the game aren't ours to film, so two pages stand in for them:
   `stage/pob.html` (a plain copy of PoB's Import/Export tab, with PoB's own labels) and
   `stage/game.html` (a plain inventory grid holding the same item pictures the app shows).
2. **`build.mjs`** writes one HyperFrames project per video and game from each storyboard in
   `videos/` (camera moves, the cursor, typed text, captions), using `kit.mjs`.
3. **`render.mjs`** renders each project with HyperFrames, shrinks the result with ffmpeg
   (H.264, CRF 31, no sound: the tour plays them muted in a loop) and saves the poster frame.

```powershell
cd overlay
npx electron tour-videos/capture.mjs
node tour-videos/build.mjs
node tour-videos/render.mjs
```

All three take `--game poe1|poe2` and `--only check,guide`. Needs Node 22.19+ and ffmpeg.
Everything in between lands in `tour-videos/.work/` (not committed): open
`.work/<game>/<video>/` with `npx hyperframes preview` to scrub a video, or
`npx hyperframes check` to lint it.

## Changing a video

- **The app's look changed:** run the three commands again. Nothing else needs editing unless a
  button a storyboard clicks was renamed (capture then stops with "No element for …").
- **The story:** edit `videos/<name>.mjs`. `capture()` films the screens, `story()` places them
  in time: `d.look()` moves the camera, `d.move()` / `d.click()` the cursor, `d.cut()` shows the
  next screen, `d.type()` types, `d.caption()` adds the line at the bottom.
- **The hotkey** is never named: the screens are filmed with `?hotkey=your key` and the captions
  say "your hotkey", because players set their own and the tour's text shows theirs.
- **Item pictures** are on. To film without them, add `&noart=1` to the `settings.html` links
  in `videos/*.mjs` (the inventory in `stage/game.html` falls back to plain icons when its `art`
  port is left out).
