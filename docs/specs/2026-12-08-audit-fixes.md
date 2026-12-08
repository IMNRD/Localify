# Audit fixes: temp files, drive roots, scan races
<!-- feature-integrator spec · created 2026-12-08 · branch claude/relaxed-brahmagupta-sir5e9 -->

## Items
| ID | Type | Request (user's words) | Agreed approach |
|---|---|---|---|
| I1 | bug | "fix 1": a song from an earlier run can be saved under a new song's name | Empty `download-tmp` once when the queue is created (`fs.rmSync(tmpDir, {recursive, force})`) |
| I2 | bug | "fix 2": removing one folder wipes a whole-drive folder's songs | Folder-prefix checks use `f` when it already ends in a separator, else `f + sep` (`ipc.js` `isUnder`, `folders.js` `computeGroups`) |
| I3 | bug | "fix 3": a downloaded song shows as missing if a scan is running | End of scan marks a track unavailable only if unseen **and** its file is gone |
| I4 | bug | "fix 4": the subfolder-playlist offer is silently lost | `runScan` sends `scan-progress {scanning:false}` only when no follow-up scan is queued |

## Decisions & tradeoffs
- I1: clean the folder at start, instead of making job ids unique per session. Cleaning also removes junk left by a crash. Tradeoff: none; only the queue writes there.
- I4: fixed in main (`runScan`), not in the renderer. One condition. Tradeoff: the scan bar stays visible across the queued follow-up scan.

## Files & areas expected to change
`src/main/downloader.js`, `src/main/ipc.js`, `src/main/folders.js`, `src/main/scanner.js`, `test/downloader.test.js`, `test/folders.test.js`, `test/scanner.test.js`.

## Security & sensitivity flags
| ID | Item | Surface | Why sensitive | Safe default | Human action required |
|---|---|---|---|---|---|
| SEC-1 | I1 | destructive file operation | recursive delete at startup | only `path.join(store.dir, 'download-tmp')`, a path built by the app, never from user/CSV input | ⚠️ needs human review: confirm nothing else should ever live in that folder |
| SEC-2 | I2 | destructive data operation | changes which tracks `removeFolder` deletes | only stops wrongly deleting songs under a drive-root folder; never deletes in new cases | ⚠️ needs human review |

## Out of scope / deferred
Audit findings 5–10 (duplicate downloads, id validation, cover extension, snapshot throttling, stale copy, dead code).

## Build order & checkpoints
1. I1, 2. I2, 3. I3, 4. I4 (independent; audit order).

## Baseline
`npm test`: all 4 suites pass. `test/smoke.js`: 71 passed, 0 failed (2026-12-08, Linux).

## Rubric
| # | Item | Criterion | Check type | Check | Result |
|---|---|---|---|---|---|
| 1 | I1 | Stale `dl1.*` files in tmpDir are gone after `createQueue` | test | `test/downloader.test.js` › stale temp files removed | |
| 2 | I2 | Drive root `D:\` contains `D:\Music\a.mp3` (win32 paths) | test | `test/folders.test.js` › drive root | |
| 3 | I2 | Subfolders of a root folder that ends in a separator are offered as groups | test | `test/folders.test.js` › drive root groups | |
| 4 | I3 | A track whose file exists but was not walked stays available after scan; a deleted file becomes unavailable | test | `test/scanner.test.js` › unseen but existing | |
| 5 | I4 | No `scanning:false` is sent while a follow-up scan is queued | manual | 1. Add a large folder 2. While scanning, add a second folder with subfolders 3. The subfolder-playlist offer appears after the scan bar disappears | |
| 6 | all | No regressions | command | `npm test` passes; smoke test → `71 passed, 0 failed` | |

## Open risks
- Windows behaviour is untested here; I2's win32 check uses `path.win32` on Linux.
