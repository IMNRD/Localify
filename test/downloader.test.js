// Download queue test: pure helpers always; the queue itself with a fake yt-dlp + real ffmpeg (skipped without ffmpeg).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createQueue, pickResult, safeName } = require('../src/main/downloader');

// pickResult: title must appear; bad ids are ignored
const e = (id, title) => ({ id, title });
assert.strictEqual(pickResult([e('aaaaaaaaaaa', 'Adele - Rolling in the Deep'), e('bbbbbbbbbbb', 'Adele - Hello (Official Music Video)')], 'Hello').id, 'bbbbbbbbbbb');
assert.strictEqual(pickResult([e('bbbbbbbbbbb', 'Othello Live')], 'Hello'), null, 'whole words only');
assert.strictEqual(pickResult([e('../../etc/x', 'Hello')], 'Hello'), null, 'video id must be 11 safe chars');
assert.strictEqual(pickResult(undefined, 'Hello'), null);
// safeName: no path tricks, no reserved Windows names, never empty
assert.strictEqual(safeName('AC/DC - Back: In "Black"?'), 'AC_DC - Back_ In _Black__');
assert.strictEqual(safeName('..\\..\\evil.'), '.._.._evil');
assert.strictEqual(safeName('CON'), '_CON');
assert.strictEqual(safeName('   '), 'Untitled');
assert.ok(safeName('x'.repeat(500)).length <= 120);

let ffmpeg = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpeg = false; }
if (!ffmpeg) { console.log('downloader tests passed (queue part skipped: ffmpeg not found)'); process.exit(0); }

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'localify-dl-'));
const fake = path.join(root, 'yt-dlp');
fs.copyFileSync(path.join(__dirname, 'fake-yt-dlp.js'), fake);
fs.chmodSync(fake, 0o755);
const outDir = path.join(root, 'music', 'Localify Downloads');

(async () => {
  const finished = [];
  let done;
  const idle = new Promise((r) => { done = r; });
  // files left by a killed earlier session would be resumed or reused by yt-dlp (job ids restart at 1)
  fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
  for (const f of ['dl1.m4a', 'dl1.m4a.part', 'dl2.webp']) fs.writeFileSync(path.join(root, 'tmp', f), 'stale');
  const q = createQueue({
    tools: { ytdlp: fake, ffmpeg: 'ffmpeg' }, tmpDir: path.join(root, 'tmp'),
    onChange: () => { const s = q.state(); if (s.jobs.length && s.jobs.every((j) => j.status === 'done' || j.status === 'failed')) done(); },
    onFinished: async (j, file) => { finished.push([j.title, file]); },
  });
  assert.ok(!fs.existsSync(path.join(root, 'tmp')), 'stale temp files from an earlier session are removed');
  const item = (title, index) => ({ title, artist: 'Some Artist', album: 'Some Album', playlistId: 'p000000000001', index, outDir });
  q.add([item('Hello', 0), item('Hello', 1), item('nomatch song', 2), item('Bad/Name: "x"', 3)]);
  await idle;
  const st = q.state();
  assert.deepStrictEqual(st.jobs.map((j) => j.status), ['done', 'done', 'failed', 'done'], JSON.stringify(st.jobs));
  assert.strictEqual(st.jobs[2].error, 'No good match');
  assert.ok(st.avgMs > 0);
  const files = fs.readdirSync(outDir).sort();
  assert.deepStrictEqual(files, ['Some Artist - Bad_Name_ _x_.m4a', 'Some Artist - Hello (2).m4a', 'Some Artist - Hello.m4a'], 'never overwrites, safe names');
  assert.deepStrictEqual(fs.readdirSync(path.join(root, 'tmp')), [], 'temp files cleaned up');
  const mm = await import('music-metadata');
  const { common } = await mm.parseFile(path.join(outDir, 'Some Artist - Hello.m4a'));
  assert.deepStrictEqual([common.title, common.artist, common.album, !!common.picture?.length], ['Hello', 'Some Artist', 'Some Album', true], 'tagged from the CSV, with cover');

  // retry re-runs a failed job
  q.retry(st.jobs[2].id);
  assert.strictEqual(q.state().jobs[2].status === 'waiting' || q.state().jobs[2].status === 'searching', true);
  await new Promise((r) => setTimeout(r, 1500));
  assert.strictEqual(q.state().jobs[2].status, 'failed');

  // cancel stops running and waiting work; finished songs stay listed
  process.env.FAKE_YTDLP_DELAY = '400';
  q.add([item('Slow One', 4), item('Slow Two', 5), item('Slow Three', 6)]);
  await new Promise((r) => setTimeout(r, 600));
  q.cancel();
  assert.deepStrictEqual(q.state().jobs.map((j) => j.status), ['done', 'done', 'done'], 'only finished jobs remain');
  await new Promise((r) => setTimeout(r, 2500));
  assert.ok(!fs.readdirSync(outDir).some((f) => f.includes('Slow')), 'canceled songs are not saved');

  // a missing tool gives a clear error
  const q2 = createQueue({ tools: { ytdlp: path.join(root, 'nope'), ffmpeg: 'ffmpeg' }, tmpDir: path.join(root, 'tmp'), onChange: () => {} });
  q2.add([item('Hello', 0)]);
  await new Promise((r) => setTimeout(r, 300));
  assert.match(q2.state().jobs[0].error, /missing\. Run "1 - Install Localify\.bat" again/);

  fs.rmSync(root, { recursive: true, force: true });
  console.log('downloader tests passed');
})().catch((err) => { console.error(err); process.exit(1); });
