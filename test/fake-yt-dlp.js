#!/usr/bin/env node
// Stand-in for yt-dlp in tests (YouTube is not reachable from CI). Search: titles containing "nomatch" find nothing useful.
// Download: prints progress lines, then writes a 2 s AAC file and a WebP thumbnail with the real ffmpeg.
// FAKE_YTDLP_DELAY = ms between progress lines.
const { execFileSync } = require('child_process');
const args = process.argv.slice(2);
const last = args[args.length - 1];
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

if (args.includes('--version')) { console.log('2026.11.23'); process.exit(0); }
if (last.startsWith('ytsearch')) {
  const term = last.replace(/^ytsearch\d*:/, '');
  const title = term.split(' - ').slice(1).join(' - ');
  const entries = /nomatch/i.test(term) ? [{ id: 'aaaaaaaaaaa', title: 'Something Else Entirely' }]
    : [{ id: 'bbbbbbbbbbb', title: `Some Artist - ${title} (Official Video)` }];
  console.log(JSON.stringify({ entries }));
  process.exit(0);
}
const out = args[args.indexOf('-o') + 1];
for (const p of [5, 40, 80, 100]) { console.log(`[download]  ${p}.0% of 1.00MiB at 1.00MiB/s ETA 00:01`); sleep(+process.env.FAKE_YTDLP_DELAY || 0); }
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'aac', '-f', 'ipod', out.replace('%(ext)s', 'm4a'));
ff('-f', 'lavfi', '-i', 'color=c=red:s=320x180', '-frames:v', '1', out.replace('%(ext)s', 'webp'));
