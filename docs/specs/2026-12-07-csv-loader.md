# CSV playlist loader
<!-- feature-integrator spec · created 2026-12-07 · branch CSV_Loader -->

## Items
| ID | Type | Request (user's words) | Agreed approach |
|---|---|---|---|
| I1 | feature | "add the functionality of this feature [CSVMusic] into the settings on the desktop app" | Settings → "Import playlists" → "Import from CSV…". Read a TuneMyMusic-style CSV, match each row to songs already in the library (title + artist), create one Localify playlist per CSV playlist, or replace the songs of the one imported earlier. Show a summary with songs not found. Offline; nothing is downloaded. |

## Decisions & tradeoffs
- I1: matched to the local library instead of CSVMusic's YouTube search and download. Localify stays offline, with no new binaries and no YouTube ToS exposure. Tradeoff: songs the user doesn't own stay missing.
- I1: CSVMusic has no license file, so none of its code is copied. Only the idea and the CSV column names (`Track name`, `Artist name`, `Album`, `Playlist name`) are reused.
- I1: matching is on the cleaned title (case, accents, `(feat. …)`, `[…]` and `- Remastered…`-style suffixes ignored) plus at least one shared artist. Title-only matching was rejected because songs with the same title by different artists would get mixed up. Tradeoff: songs tagged very differently are missed.
- I1: a small CSV parser written here (quotes, BOM, `,` or `;`) instead of the `csv-parse` npm package, to avoid adding a dependency.
- I1: re-importing a playlist finds it by `sourceKey = "csv:" + lowercase name` and replaces its `trackIds`, keeping its name, cover and description. Folder `sourceKey`s are 12 hex characters, so the two kinds can't clash.

## Files & areas expected to change
- `src/main/csv.js` (new): `parseCsv(text)`, `matchCsv(rows, tracks, fallbackName)`
- `src/main/ipc.js`: `importCsv` handler
- `src/main/preload.js`: `importCsv`
- `src/renderer/app.js`: Settings section, `importcsv` action, summary modal
- `test/csv.test.js` (new), `package.json` test script, `test/smoke.js`
- `GETTING_STARTED.md`, `HANDOFF.md`

## Security & sensitivity flags
| ID | Item | Surface | Why sensitive | Safe default | Human action required |
|---|---|---|---|---|---|
| SEC-1 | I1 | File upload (a CSV the user chooses is read in the main process) | Untrusted file contents come into the app and are shown on screen | The main process opens the dialog, and the renderer never sends a path. Only `.csv` files up to 10 MB, read as UTF-8 text and never run. Fields are cut to 200 characters (playlist names to 100), at most 200 playlists per file, and at most 200 missing songs listed per playlist. (A per-playlist row cap was dropped during the build because the 10 MB limit already bounds the work.) Everything shown goes through `esc()`. | ⚠️ needs human review: confirm the 10 MB limit is fine |

## Out of scope / deferred
- Downloading missing songs (YouTube/yt-dlp), M3U export, per-row match review, and fuzzy or duration matching.

## Build order & checkpoints
1. I1 (single item).

## Baseline
- `npm test`: scanner and folder grouping tests passed.
- `xvfb-run … electron test/smoke.js`: 65 passed, 0 failed.

## Rubric
| # | Item | Criterion | Check type | Check | Result |
|---|---|---|---|---|---|
| 1 | I1 | Parser handles quotes, embedded commas and newlines, `""`, BOM, `;` separator and CRLF | test | `test/csv.test.js › parse` | PASS |
| 2 | I1 | Matching ignores case, accents and feat/remaster suffixes, needs a shared artist, and skips unavailable tracks | test | `test/csv.test.js › match` | PASS |
| 3 | I1 | Rows group by `Playlist name` in order; the file name is used when the column is missing; missing required columns throw | test | `test/csv.test.js › grouping` | PASS |
| 4 | I1 | `npm test` runs the new test and passes | command | `npm test` → exit 0, prints `csv import tests passed` | PASS |
| 5 | I1 | Importing creates playlists with the matched songs in order and the summary lists songs not found | test | `test/smoke.js › CSV import creates playlists…` | PASS |
| 6 | I1 | Re-importing replaces the songs of the same playlist instead of creating a new one | test | `test/smoke.js › re-import updates…` | PASS |
| 7 | I1 | A non-CSV file or a cancelled dialog changes nothing; CSV text containing HTML shows as text | test | `test/smoke.js › bad CSV…` | PASS |
| 8 | I1 | No regressions in the existing smoke checks | command | smoke run → 0 failed | PASS (68 passed, 0 failed) |
| 9 | I1 | The section looks like the mockup | manual | 1. `npm start` 2. Open Settings 3. See "Import playlists" between Music and Video folders 4. Click "Import from CSV…" and pick a TuneMyMusic CSV → summary dialog | MANUAL (layout seen in smoke screenshot `13b-csv-import`; still to be checked on Windows) |

## Open risks
- TuneMyMusic column names may vary between exports. Common aliases are accepted (`Track name`/`Title`, `Artist name(s)`/`Artist`).
- Artists are compared as whole names after splitting on `,` `&` `;` `/` ` feat.` ` x `, so a tag like "A and B" vs "A, B" may not match.
