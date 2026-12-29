# Environments agent

**Role** `environments`
**Scope** P13 in M6: scenes, light, ambient sound, own files and presets. Decision in [ADR 0014](../adr/0014-environments.md).
**Status** The module works in Chromium, Firefox and, without sound, in WebKit on Windows. The reader shows it through `reflow/reader-scene.ts`, with own files in `storage/scene-files.ts`.

## Connect it

Import from `apps/web/src/scenes/index.ts`.

```tsx
const [scene, setScene] = useState(() => repairState(stored));   // any stored value, or undefined
const sound = useSceneSound(scene, store);                       // inside the reader: leaving it stops the sound
const stillness = useStillness();

<div className="reflow-stage scene-host">
  <SceneBackdrop state={scene} store={store} still={scene.still || stillness !== null} dark={tone === 'dark'} />
  …the book…
</div>
<Panel title="Scene and sound">
  <ScenePanel state={scene} onChange={setScene} sound={sound} store={store} stillness={stillness} />
</Panel>
```

- `store` must be the same object on every render. A new one restarts the sound controller.
- `onChange` gets a function from the old state to the new one, like the setter of `useState`. Files are added while other changes go on, so do not replace it with a plain value.
- Where more than one tab can change the scene, `onChange` runs the function on the stored state in one transaction and returns a promise of what is stored then, or null when it could not be stored. A file is added or removed only with that answer. The function can run more than once, so make ids and dates outside of it. `reflow/reader-scene.ts` does all this.
- `isOriginal` tells `ScenePanel` that no scene is behind the pages now. It then says so.
- Save `scene` whenever it changes. It is plain JSON. Pass what was stored through `repairState` before using it.
- `scene-host` gives the parent `position: relative` and `isolation: isolate`. Without it the picture lies behind the background of the page.
- The parent needs a size of its own. The picture fills it and never changes it.
- With no picture chosen, `SceneBackdrop` renders nothing and the desk colour stays.
- Text that stands directly on the desk, such as `.reflow-empty`, needs the class `scene-plate` when a scene is on.
- To continue a stored sound when a book is opened, call `sound.play()` in the click handler that opens it. This is a product decision and does not happen now.

**The book has to leave room**, or almost nothing of a scene shows. The reader makes it smaller while a scene is on.

### File store port

```ts
type SceneFileStore = {
  put(id: string, file: Blob): Promise<void>;
  get(id: string): Promise<Blob | null>;   // null when the file is gone
  remove(id: string): Promise<void>;
};
```

Ids are random UUIDs made by the module. A `put` that fails with `QuotaExceededError` is reported as missing space. `scene.files` lists every id in use, so a stored id that is not in this list can be deleted. Keep `blob.type`. A backup needs the state and the files behind `scene.files`.

### Content Security Policy

`img-src` needs `blob:` for own pictures. `media-src` needs `blob:` to read the length of an own sound before it is decoded. Nothing needs inline scripts, `eval` or another host.

## Files

| Path | Content |
| --- | --- |
| `settings.ts` | State, defaults, repair, presets |
| `catalogue.ts` | The four scenes and five lights |
| `scene-backdrop.tsx`, `scene-motion.tsx`, `scenes.css` | Picture and moving parts |
| `scene-panel.tsx`, `scene-files.tsx`, `scene-presets.tsx`, `scene-panel.css` | Panel |
| `sound/controller.ts` | Start, stop, mute, interruptions |
| `sound/soundscape.ts`, `sound/scapes.ts`, `sound/material.ts` | The four sounds |
| `file-kinds.ts`, `own-picture.ts`, `own-sound.ts`, `own-files.ts` | Checks of own files |
| `demo/` | Demo page, its server and the sound measurement. Not in the product build |
| `scripts/scenes-render.mjs`, `scripts/scenes-art/` | Paints the pictures |

```sh
node apps/web/src/scenes/demo/serve.ts 4193      # demo page, add ?panel, ?dark or ?empty
node scripts/scenes-render.mjs                   # all pictures, about 8 minutes, most of it for the library
node scripts/scenes-render.mjs rain --draft out  # half size as PNG, for looking at
pnpm exec vitest run apps/web/src/scenes
pnpm exec playwright test tests/scenes.spec.ts   # serves the demo page itself
```

## Limits for own files

| | Picture | Sound |
| --- | --- | --- |
| Types | JPEG, PNG, WebP, AVIF where the browser can | MP3, M4A, WAV, OGG, FLAC, WebM, AAC where the browser can |
| File size | 40 MB | 20 MB, or 5 MB when the length is unknown |
| Content | 64 pixels a side up to 50 megapixels | 1 second to 5 minutes |
| Stored | WebP or JPEG, longest side 2560 pixels | The original bytes |
| Number | 8 | 8 |

## Measurements

2026-12-26, Intel Core i7-8665U, 8 threads, Windows 10, headless Chromium, other builders active.

| Scene | Landscape | Portrait | Preview | Together |
| --- | --- | --- | --- | --- |
| Rainy evening | 89.6 kB | 47.9 kB | 5.2 kB | 142.7 kB |
| Traditional library | 90.3 kB | 47.6 kB | 7.0 kB | 144.9 kB |
| Forest retreat | 92.0 kB | 46.8 kB | 7.6 kB | 146.4 kB |
| Midnight focus | 69.9 kB | 46.0 kB | 3.4 kB | 119.3 kB |

A device loads one composition.

Sound at full volume, 45 seconds rendered with a fixed seed. The start volume of 60% is 9 dB lower. "Heard" uses the A curve of the ear. CPU is a share of one core and varies with the load of the machine. A click would show as a jump far above the usual one.

| Sound | RMS | Heard | Peak | Seconds from quietest to loudest | Largest jump between two samples at start, volume change, stop | CPU |
| --- | --- | --- | --- | --- | --- | --- |
| Rain | -32.6 dB | -33.3 dB | -16.2 dB | -34 to -29.6 dB | 0.011, 0.031, 0.006 (usual: 0.071) | 1.1 to 1.5% |
| Library | -33.9 dB | -40.3 dB | -14.5 dB | -35.8 to -32.7 dB | 0.006, 0.014, 0.002 (usual: 0.091) | 2.1 to 2.7% |
| Forest | -36.4 dB | -37.2 dB | -18.6 dB | -40.8 to -30.7 dB | 0.002, 0.005, 0.001 (usual: 0.046) | 1.4 to 7.7% |
| Midnight | -37.5 dB | -42.7 dB | -22.0 dB | -39 to -36.6 dB | 0.002, 0.009, 0.002 (usual: 0.030) | 2.0 to 2.7% |

At the moment the context closes, less than -100 dB is left of the sound. The first sample is 0. The first start on this machine takes about 0.5 seconds because the browser opens the audio device. Building a sound takes 40 to 200 ms on the main thread.

Moving parts cost 0.1 to 1.1% of the main thread, with no layout. The work of the graphics processor was not measured.

Text on `scene-plate` has a contrast of at least 10.6:1 over all four scenes in light and dark. That is the lowest pixel in screenshots without a light tint. The plate is 92% opaque, so even pure white or black behind it leaves about 10:1.

## Artwork and sound: origin and licence

- All pictures in `apps/web/src/scenes/art/` are original. They were painted by the code in `scripts/scenes-art/`, written for this project with Claude Code. No photo, texture, font, brush, 3D model or generated image from another source was used.
- All sounds are original. They are computed at runtime by the code in `apps/web/src/scenes/sound/`. No recording or sample was used.
- The noise, blur, ray intersection and filter methods are common textbook techniques.
- No third-party licence applies and no attribution is needed. The repository has no licence file yet. Pictures and sounds will be under the licence the owner chooses for the code.

## Known limits

- Nobody has listened to the sounds yet. They were checked by level, spectrum and spectrogram only.
- No phone and no Safari was tested. WebKit on Windows has no Web Audio, so sound in Safari is unproven. On an iPhone the silent switch probably mutes it.
- Firefox shows the readable part of a damaged picture instead of refusing it.
- An audio file that states a wrong, short length is decoded before the real length is known. The 20 MB limit bounds the file, not the decoded size.
- Decoding a 50 megapixel picture takes about 200 MB for a moment.
- Only some browsers tell memory, data saving and battery. Others always get the moving picture unless reduced motion is set.
- A newer settings version is read as far as it is understood. Saving it again drops what was unknown.
- The texts are English and not in a string table, like the rest of the lab.
