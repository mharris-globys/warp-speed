# Warp speed

First-person flight through generated space scenes, with a different warp effect on every jump. Raw WebGL2, no libraries, no build step, no network requests.

**To run it, open `index.html` in a browser.** A static file server works too.

## What it does

- 17 warp effects, 7 transitions that each run both into and out of warp, and 41 kinds of destination. Every destination is generated from a seed, so two visits to the same kind of place differ.
- The next place is built while the warp is on screen, so arriving costs texture reads instead of noise.
- On Auto quality the render resolution starts at 1080p, climbs toward the screen's own (up to 5.8 megapixels) while there is room, and drops as far as 40% of 1080p to hold 60 fps. A transition draws two pictures at once. Auto settles its size on the first frame, from what this GPU took for the earlier ones, and the usual size is back before the picture comes to rest. This needs a browser that lets a page time the GPU; elsewhere Auto only reacts to slow frames.
- The first picture waits for five shader programs. The rest are compiled two at a time behind the first warp, and no place is arrived at before all are ready.
- With the system's reduced motion setting on, there is no flight: scenes are still and cross-fade. Of the places that answer a tap only the space gate does, and its surface fades in and out.
- Some scenes flash. **Reduce flashing** in the controls puts them in a calm form in which no part of the picture goes bright and dark more than three times a second. The trench run at the battle station has one, and so has every warp: it never twists, most are slower, one is a little darker, and the transitions in and out are gentler. Moved during a warp, the switch takes a second, and a twist comes out slowly. The switch is off at first, which a line on the picture says for a few seconds at the start, and reduced motion always turns it on. A page that embeds the engine can start with it on: `WarpEngine.create(canvas, { calm: true })`, or set `cfg.calm` at any time.

## Controls

| Input | Effect |
|---|---|
| Space | Engage, or leave warp early |
| f | Full screen on or off |
| t | Show or hide timings |
| Click or tap the scene | A few places answer. The battle station fires, blows up when tapped again while it charges, and a tap on the groove round its middle starts the trench run. The ringed station opens the wormhole beyond it, and an open wormhole shuts. The space gate stops turning, dials seven symbols and opens, and another tap shuts it |
| c, or the button at the upper right | Open or close the controls: warp, way in, way out, speed, twist, destination, time at each stop, quality, whether warps and locations are titled, and reduced flashing |
| Escape | Close the controls |

Safari on iPhone gives full screen to video only, so the button is hidden there. Added to the Home Screen from a served copy, the page opens without the browser's bars.

The controls start closed. The buttons at the upper right fade after 4.5 seconds without input. Choices are kept in this browser.

## Files

| File | Contents |
|---|---|
| `src/shaders.js` | GLSL for skies, planets, suns, rocks, nebulas, light shafts, transitions, bloom and tone mapping |
| `src/warps.js` | The warp effects. Add one by adding an object to the list |
| `src/world.js` | The destination generator. Pure data, no GL |
| `src/objects.js` | Set pieces such as stations, gates and the wormhole, each its own shader |
| `src/trench.js` | The trench run at the battle station: its flight and its shaders |
| `src/engine.js` | Renderer, director, resolution control |
| `src/page.js`, `page.css` | The page around it |

Two rules to keep when changing effects: we fly forward, so everything grows outward from the centre, and no patch of screen may flash faster than 3 times a second while **Reduce flashing** is on.

## Checks

```
npm test          # generator, catalogue and exporter. Node 20 or newer, nothing to install
npm run format    # prettier
```

## Using the engine elsewhere

```
node tools/export-esm.mjs <directory>
```

This writes the six engine files as ES modules, formatted by the receiving project's prettier, and `source.json` with the commit they came from and a hash of each. Commit changes to `src/` first. Change the engine here and export again; do not edit the exported copies.

## License

MIT, see `LICENSE`. Work by others that this includes, and its licences: `THIRD-PARTY-NOTICES.md`.
