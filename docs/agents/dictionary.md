# Dictionary agent

**Role** `dictionary`
**Scope** English lookup, pack integrity, saving packs and licence inventory. Decision in [ADR 0009](../adr/0009-english-dictionary-pack.md), rights in [asset licences](../ASSET_LICENSES.md).
**Status** Lookup works in the production build, online and offline, in the dictionary view and for a selected word in the reader. The pack is part of the files saved for offline use and can also be saved alone.

## Interfaces

- `apps/web/src/dictionary/dictionary.ts` exports `lookup(word)` and `credits()`. Import from here.
- `LookupResult` has five states: `found`, `no-entry`, `no-word` (nothing in the input can be looked up, such as an emoji), `pack-missing` (`not-found`, `unreachable`, `not-saved` or `damaged-copy`) and `pack-damaged` (with the file name). Only an unsupported browser, such as one without a secure context, makes `lookup` throw.
- `found.entries` lists headwords in order. `baseOf` is null for the word itself, otherwise `inflection`, `possessive`, `contraction` or `spelling`. An inflected form shows only the parts of speech it belongs to, so "ran" shows the verb "run".
- `functionWord` marks grammar words. "he" finds helium, and the panel says that the grammar word itself is not covered.
- `normalise.ts` makes the lookup keys. The build script imports the same file, so rebuild the pack after changing `dictionaryKey`.
- A file that failed its integrity check is requested past the HTTP cache the next time, so "Try again" can get a good copy, if such a request is allowed at all. See the table below.
- The pack reader keeps the 16 most recently used shards as text. That is about 2 MB of characters by calculation. Heap use was not measured.

## Lookups before the pack is saved

A lookup requests the part of the dictionary around a word, about 660 entries. That hints at what somebody reads. So `lookup` answers `pack-missing` with the reason `not-saved` until the pack is saved or the reader allowed online lookups. This is the careful choice while decision 7 of the [feasibility report](../M1_FEASIBILITY_REPORT.md) is open.

Saved files are read directly from Cache Storage, first from the pack, then from the files for offline use. Neither the server nor the offline worker is needed, because after a hard reload no worker stands between the page and the server. Each copy is checked against its SHA-256.

| When | Request |
| --- | --- |
| The dictionary is opened or a word is looked up, and no intact list of files is saved | `manifest.json`, the same for every word |
| Lookup, the file with the word is saved and intact | None |
| Lookup, the file is not saved or damaged, no yes to online lookups | None. The app asks first |
| Lookup or "Try again", the file is not saved or damaged, with a yes | The one file around the word |
| "Save the dictionary" | Every file that is missing |
| "Save the dictionary again", after a lookup met a damaged file | Every file, because the damaged one alone would hint at the word |
| "Check and repair" in the settings, or the repair of the files for offline use | Only damaged and missing files. Which these are does not depend on a word |

This holds in the reader, in the dictionary view and in the settings. The tour looks nothing up. The yes is read from the storage at each lookup, so one that was taken back in another tab counts at once.

- `online-lookup.ts` keeps the answer in the preference `dictionary`. It can be taken back in the settings.
- `pack-cache.ts` saves a pack in Cache Storage under `reader-pack-dictionary-en-<hash>`. Every file is checked against its SHA-256 before it is stored. A stopped download goes on where it was. Files that the offline worker has saved count as saved.
- `packs.ts` lists the packs with version, size and licence. `pack-list.tsx` shows them in the settings. English is the only language. Text recognition is saved together with the app.
- `define-card.tsx` exports `DefineCard({ word, onClose, onOpenDictionary? })` for the reader. `open-word.ts` opens the dictionary with a word that is not part of the address.

## Pack

`apps/web/public/dictionary/en/` holds `manifest.json`, `LICENSE.txt` and 237 files in `shards/`. A shard is gzip text with one line per key: `"key"`, a tab, then `{ e: entries, f: base forms }`. `pack-format.ts` describes and checks the shape.

```sh
node scripts/dictionary-build.mjs          # download, verify and write the pack and pack-pin.ts
node scripts/dictionary-build.mjs --check  # compare the pack on disk with a fresh build
```

The archive is read in memory, so no name inside it becomes a path. Output is the same on repeated runs on this machine. Another Node or zlib version may compress differently and change the hashes. Use the pinned Node.

## Good to know

- The build reads the `dictionary/` folder and adds all its files, 239 files and 9.3 MB, to the offline manifest.
- `.gitattributes` turns off line ending conversion for the pack. Without that, a Windows checkout would rewrite `manifest.json` and the app would report a damaged pack.
- Vite 8.4.5 allows one preview process per project. Two people running `pnpm test:e2e` at once fail with `vite:command-lock`, even on different ports.

## Measurements

2026-12-24, Intel Core i7-8665U, 8 threads, 16 GB, Windows 10 build 19045, headless Chromium 161.0.8219.4, production build on loopback. Other builders were using the machine. Times run from submitting the form to the result being in the page, for 246 words, all found.

| Case | First lookup p50 / p95 / max | Same word again p50 / p95 / max |
| --- | --- | --- |
| Empty HTTP cache | 15.5 / 27.6 / 40.8 ms | 2.6 / 22.6 / 68.1 ms |
| Service worker cache, server stopped | 14.0 / 24.6 / 69.5 ms | 3.4 / 31.2 / 62.6 ms |
| Empty HTTP cache, CPU slowed 6 times | 97.6 / 176.1 / 645 ms | 30.5 / 61.4 / 342.7 ms |

The panel loads the manifest when it opens, so these times leave it out. Loopback has no network delay. Before the pack is cached, a real connection adds one or two round trips. The slowed run stands in for a weak device. No phone was tested.

```sh
node scripts/dictionary-measure.mjs http://127.0.0.1:4178      # needs a running preview
node scripts/dictionary-measure.mjs http://127.0.0.1:4178 6
node scripts/dictionary-coverage.mjs path/to/text.txt
```

| Size | Bytes |
| --- | --- |
| Shards, compressed | 9,285,851 |
| Shards, unpacked | 31,013,620 |
| Largest shard | 42,749 |

Coverage leaves out grammar words, which are about 43 to 45% of the running words in the novels. The rest is mostly names.

| Text | Running words found | Different words found |
| --- | --- | --- |
| Pride and Prejudice (Gutenberg 1342) | 96.8% | 97.2% |
| The Invisible Man (Gutenberg 5230) | 97.3% | 96.7% |
| First 3,000 of the `google-10000-english-usa` list, including 461 found only through a base form | 96.7% | 96.7% |

The texts stay in `.cache/` and are not in the repository.

## Evidence from M1

98 unit tests and 11 Chromium tests passed, with lint, typecheck and build. The unit tests check 36 inflected forms against the shipped pack. The browser tests cover lookup, input without a word, a missing pack and retry, an unreachable host, a forged shard and retry past the HTTP cache, the exact requests made, keyboard use and a 360 px screen.

The offline row above came from a one-off copy of the build, made before the pack was part of the offline manifest. The profile was prepared online, then the browser was closed, the server stopped and the browser reopened offline. `tests/offline-lab.spec.ts` now covers an offline lookup after a browser restart, a damaged shard found by the check at start, and a lookup that meets one.

## Failed or changed

- The first pack used 256 KB shards parsed as whole JSON files. With the CPU slowed 6 times it took 372.6 ms at p95, over the target. Smaller shards and parsing one record brought it to 176.1 ms. The later run also applied the slowdown after page load and used a plain static server, so the two runs are not strictly equal.
- Regular rules read the noun "number" as the comparative of "numb". Comparatives now apply to a word with its own entry only if it is also an adjective.
- "tête", old spellings such as "sperits" and many surnames have no entry.
- WordNet gives no order between parts of speech, so "better" lists its noun first.
- Firefox, WebKit, real phones and screen readers were not tested.

## Resume

The owner still has to decide about online lookups. Dropping them means removing `online-lookup.ts` and the second button in `ask-first.tsx`.
