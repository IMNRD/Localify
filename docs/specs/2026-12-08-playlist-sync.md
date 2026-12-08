# Playlist sync from an Exportify folder
<!-- feature-integrator spec · created 2026-12-08 · branch Playlist_Sync (based on CSV_Downloader) -->

## Items
| ID | Type | Request (user's words) | Agreed approach |
|---|---|---|---|
| I3 | feature | "create a pipeline to check spotify playlists, get the csv, and then use the downloader to get the music" | Settings → **Playlist sync**: pick a folder. Each top-level `.csv` in it (Exportify "Export All", unzipped) becomes a playlist. Songs are matched to the library; the rest go to the download queue. |
| I4 | feature | "check playlists or a playlist for updates" · "only start it manually. with the option to toggle it on start up or a timer" | **Check** per playlist (Settings row and playlist header) and **Check all now**. Optional "Check when Localify starts" and "Check every 1/6/24 hours", both off by default. New songs are matched or downloaded at their position. Removed songs are always asked about (tick boxes, **Keep all** / **Remove ticked songs**). A CSV that disappears stops syncing; the playlist stays. |

## Decisions & tradeoffs
- I3: no Spotify API. It needs the developer to have Premium (owner has none) and only reads owned playlists. Exportify CSVs dropped in a folder instead. Tradeoff: the user re-exports by hand; Localify can't fetch from Spotify itself.
- I3: the last-seen CSV rows of each CSV playlist are saved (`state.csvRows`, kept out of what the window receives). This replaces the in-memory slots from I2, so download positions and "Download missing" survive restarts.
- I4: same song = same cleaned title + artist. A row that stays keeps its track (also a downloaded one). Changing the order on Spotify does not reorder the Localify playlist.
- I4: a check is synchronous file reading (≤10 MB per CSV, top-level files only, at most 500).
- I4: new files show up in the Settings list after the next check (no folder watcher).

## Files & areas expected to change
`src/main/csv.js` (`rows`, `rowKey`, `diffRows`), `src/main/ipc.js`, `src/main/store.js`, `src/main/main.js`, `src/main/preload.js`, `src/renderer/app.js`, `src/renderer/styles.css`, `test/csv.test.js`, `test/smoke.js`, docs.

## Security & sensitivity flags
| ID | Item | Surface | Why sensitive | Safe default | Human action required |
|---|---|---|---|---|---|
| SEC-1+ | I3 | Reading files from a chosen folder | Large or many files | Only `.csv` directly in the folder the user picked with the dialog; ≤10 MB each, ≤500 files; parsed as text only | ⚠️ needs human review |
| SEC-6 | I4 | Downloads without a click | With a toggle on, a check queues YouTube downloads by itself (same SEC-4 risk) | Both toggles off by default; manual checks only start on a click; nothing is removed without asking | ⚠️ Owner accepted at the gate (2026-12-08) |

## Out of scope / deferred
Spotify API/login, fetching CSVs automatically, reordering to match Spotify, a folder watcher, syncing from subfolders.

## Build order & checkpoints
1. I3 + I4 together (they share the check).

## Baseline
`npm test` passes; smoke 71/71 on CSV_Downloader.

## Rubric
| # | Item | Criterion | Check type | Check | Result |
|---|---|---|---|---|---|
| 1 | I4 | Diff keeps kept rows' tracks, finds added/removed, ignores suffix/case | test | `test/csv.test.js › diff` | PASS |
| 2 | I3/I4 | `npm test` passes | command | `npm test` → exit 0 | PASS |
| 3 | I3 | Choosing a sync folder with two CSVs and checking creates two playlists and queues the unmatched songs | test | `test/smoke.js › sync …` | PASS |
| 4 | I4 | Editing a CSV and checking that playlist shows the changes dialog; ticked removals go, unticked stay; added songs land at their position | test | `test/smoke.js › sync …` | PASS |
| 5 | I4 | Deleting a CSV marks the playlist "CSV removed"; it stays | test | `test/smoke.js › sync …` | PASS |
| 6 | I4 | Toggles persist; both default off | test | `test/smoke.js › sync …` | PASS |
| 7 | I3/I4 | No regressions | command | smoke → 0 failed | PASS (75 passed, 0 failed) |
| 8 | I3 | Real Exportify export syncs on Windows | manual | Export All on exportify.app → unzip into a folder → Settings → Playlist sync → Choose folder → Check all now | MANUAL (needs a real Exportify export on Windows) |

## Build notes
- Smoke screenshots `14a-sync-settings`, `14b-sync-changes` and `14c-sync-playlist` match mockups E, F and G.
- The I2 in-memory `csvSlots`/`lastMissing` are gone: positions come from the saved CSV rows, and a finished download fills every row of that song still waiting.
- The Settings import text said "Nothing is downloaded" (stale since I2); now "then offers to download the rest".

- Review fixes: Exportify file names (`road_trip.csv`) become "Road Trip"; row keys are saved and the title index is reused (one download update for a 1,000-row playlist: 514 ms → 17 ms); songs queued again after a restart give a toast instead of the dialog; automatic-check errors are logged; removing a duplicate song removes the last copy. Smoke still 75/75, now with Exportify file names and headers.

## Open risks
- A startup or timer check that finds changes opens the dialog and replaces any dialog already open.
- A playlist imported on CSV_Loader/CSV_Downloader (no saved rows) is rebuilt from the CSV on its first sync check, so songs added to it by hand are dropped from it once.
- Spotify reorders are not mirrored.
