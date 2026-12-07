# CSV downloads with a progress queue
<!-- feature-integrator spec · created 2026-12-08 · branch CSV_Downloader (based on CSV_Loader) -->

## Items
| ID | Type | Request (user's words) | Agreed approach |
|---|---|---|---|
| I2 | feature | "show a queue of the download progress … We will need a way to monitor progress" + "show that small progress bar at the top of the home page and the progress of the songs being downloaded in the playlist being populated itself" | After a CSV import, **Download N songs** queues every song that wasn't found. yt-dlp searches YouTube and downloads the audio, and ffmpeg tags it (title/artist/album from the CSV, cover from the thumbnail) as M4A in `<first music folder>\Localify Downloads`. Each finished song is indexed and inserted at its CSV position in the playlist. Progress shows in a Downloads view (queue), a top-bar pill, a thin bar along the top edge, a strip on Home/Music, and placeholder rows in the playlist. |

## Decisions & tradeoffs
- I2: the install script downloads pinned tool versions and checks SHA-256 (yt-dlp `2026.11.23` `yt-dlp.exe` = `622ed480…`, ffmpeg `7.1.1` essentials zip from GyanD/codexffmpeg = `04861d33…`). Chosen over "install them yourself" so there are no extra steps. Tradeoff: about 100 MB more on disk, and the versions need bumping by hand when YouTube changes.
- I2: M4A with the AAC stream copied when YouTube serves one, otherwise re-encoded at 256 kbps. Chosen over MP3 for quality and speed.
- I2: search with `ytsearch5:"artist - title"`, then take the first result whose title contains the cleaned song title. Otherwise the song fails with "No good match" instead of downloading something wrong. Tradeoff: some real matches get rejected; Retry is offered.
- I2: yt-dlp needs a JavaScript runtime for YouTube. Electron's own Node is used (`--js-runtimes node:<exe>` with `ELECTRON_RUN_AS_NODE=1`), so neither Deno nor a separate Node is needed.
- I2: the queue lives in memory; closing the app stops it. Re-importing the CSV queues only songs still missing.
- I2: while a playlist still has queued songs, its rows can't be dragged or removed. Placeholder rows would otherwise shift the indexes.

## Files & areas expected to change
`src/main/downloader.js` (new), `src/main/csv.js` (row index/album/slots), `src/main/scanner.js` (`indexFile`), `src/main/ipc.js`, `src/main/preload.js`, `src/renderer/app.js`, `src/renderer/index.html`, `src/renderer/styles.css`, `scripts/get-tools.js` (new), `startup/1 - Install Localify.bat`, `Uninstall Localify.bat`, `package.json` (test script, `extraResources`), `.gitignore`, `test/downloader.test.js` (new), `test/fake-yt-dlp.js` (new), `test/csv.test.js`, `test/smoke.js`, docs.

## Security & sensitivity flags
| ID | Item | Surface | Why sensitive | Safe default | Human action required |
|---|---|---|---|---|---|
| SEC-2 | I2 | New third-party programs | Programs downloaded from the internet run on the PC | Pinned versions from official GitHub releases, SHA-256 checked before saving; `tools/` is git-ignored | ⚠️ Approve these tools and their sources |
| SEC-3 | I2 | Running programs with CSV text | A crafted title could try to inject commands | `spawn` with argument arrays and no shell; the search text is one argument after `ytsearch5:`; the video id must match `^[\w-]{11}$`; file names are built by Localify | ⚠️ needs human review |
| SEC-4 | I2 | Network use, YouTube ToS, copyright | Localify is no longer offline | Downloads only start on a click; no account or cookies; the About text says so | ⚠️ Owner accepted the risk at the gate (2026-12-08) |
| SEC-5 | I2 | Writing files | Could overwrite the user's music | Writes only inside `Localify Downloads`; never overwrites (adds `(2)`); writes `.part` first and then renames | ⚠️ needs human review |

## Out of scope / deferred
Keeping the queue across restarts, choosing the format or folder, YouTube login and cookies, picking among match candidates, MP3.

## Build order & checkpoints
1. I2 (single item).

## Baseline
`npm test` passed (scanner, folders, csv); the smoke test passed 68/68 on CSV_Loader.

## Rubric
| # | Item | Criterion | Check type | Check | Result |
|---|---|---|---|---|---|
| 1 | I2 | Picking a result, safe file names, slot ordering | test | `test/downloader.test.js` (pure part) |  PASS |
| 2 | I2 | The queue runs a fake yt-dlp plus real ffmpeg and produces a tagged M4A with cover art; "No good match" fails; cancel stops the work; a missing tool gives a clear error | test | `test/downloader.test.js` (queue part) |  PASS |
| 3 | I2 | `npm test` passes | command | `npm test` → exit 0 |  PASS |
| 4 | I2 | Summary → Download → the pill, top-edge bar, Home strip, Downloads queue rows and playlist placeholders show while running; finished songs land in the playlist at their CSV position | test | `test/smoke.js › downloads …` |  PASS |
| 5 | I2 | No regressions | command | smoke → 0 failed |  PASS (71 passed, 0 failed) |
| 6 | I2 | Real YouTube download works on Windows | manual | 1. Run `startup\1 - Install Localify.bat` (it fetches the tools) 2. `Start Localify.bat` 3. Import a CSV with songs you don't own → Download → watch the queue → songs play |  MANUAL (YouTube unreachable from the sandbox) |
| 7 | I2 | get-tools verifies checksums | command | on Windows: run `node scripts\get-tools.js` → `tools\yt-dlp.exe` and `tools\ffmpeg.exe` exist |  MANUAL (checksum path verified here for both files; unzip needs Windows tar) |

## Build notes
- The queue test caught two jobs for the same song picking the same file name at once. Fixed by reserving names inside the queue.
- Downloading again skips songs already in the queue, including finished ones.
- Smoke screenshots `13c-downloads-queue`, `13d-downloads-home` and `13e-downloads-playlist` match the mockups.

## Open risks
- YouTube is not reachable from the build sandbox, so real search and download are untested until the Windows check (#6).
- The Electron-as-Node JS runtime is untested against real YouTube. If it fails, the fallback is to bundle Deno.
- A YouTube change can break yt-dlp. The fix is to bump the pinned version and checksum in `scripts/get-tools.js`.
