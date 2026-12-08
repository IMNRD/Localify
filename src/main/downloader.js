// Download queue: finds each song on YouTube with yt-dlp, tags it with ffmpeg and saves an M4A. Two songs run at a time.
// Programs are started with argument arrays and no shell, so text from a CSV can never become a command.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { cleanTitle, plainWords } = require('./csv');

const IMG = /\.(jpe?g|png|webp)$/i;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

// First search result whose title contains the song title ("Artist - Title (Official Video)" is the usual shape).
function pickResult(entries, title) {
  const want = ` ${cleanTitle(title)} `;
  return (entries || []).find((e) => e && /^[\w-]{11}$/.test(e.id || '') && ` ${plainWords(e.title)} `.includes(want)) || null;
}

function safeName(s) {
  const n = String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 120).replace(/[. ]+$/, '');
  return !n ? 'Untitled' : RESERVED.test(n) ? '_' + n : n;
}
// taken: paths other running jobs are about to write (two jobs can be for the same song).
function freePath(dir, base, taken) {
  let f = path.join(dir, base + '.m4a');
  for (let i = 2; fs.existsSync(f) || taken.has(f); i++) f = path.join(dir, `${base} (${i}).m4a`);
  return f;
}
// "ERROR: [youtube] abc: Sign in to confirm your age" -> "Sign in to confirm your age"
const lastLine = (s) => (String(s).trim().split(/\r?\n/).pop() || '').replace(/^ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '').slice(0, 160);

// tools: {ytdlp, ffmpeg} executable paths. onChange(): something changed (caller throttles). onFinished(job, file): song saved.
function createQueue({ tools, tmpDir, env = process.env, jsRuntime, onChange = () => {}, onFinished = async () => {} }) {
  let jobs = [], seq = 0, paused = false, running = 0;
  const times = [], taken = new Set();
  // Job ids restart at 1 each run, and yt-dlp resumes or reuses files it finds, so leftovers from a killed run must go.
  fs.rmSync(tmpDir, { recursive: true, force: true });

  function exec(j, cmd, args, onLine) {
    return new Promise((resolve, reject) => {
      const c = spawn(cmd, args, { env, windowsHide: true });
      j.child = c;
      let out = '', err = '', buf = '';
      c.stdout.on('data', (d) => {
        out += d;
        if (!onLine) return;
        buf += d;
        const lines = buf.split(/\r?\n|\r/);
        buf = lines.pop();
        lines.forEach(onLine);
      });
      c.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
      c.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`${path.basename(cmd)} is missing. Run "1 - Install Localify.bat" again.`) : e));
      c.on('close', (code) => { j.child = null; if (code === 0) resolve(out); else reject(new Error(lastLine(err) || `${path.basename(cmd)} stopped (code ${code})`)); });
    });
  }

  const tmpFiles = (j) => { try { return fs.readdirSync(tmpDir).filter((f) => f.startsWith(`dl${j.id}.`)).map((f) => path.join(tmpDir, f)); } catch { return []; } };

  async function work(j) {
    const t0 = Date.now();
    let part = null, out = null;
    try {
      j.status = 'searching'; onChange();
      const found = JSON.parse(await exec(j, tools.ytdlp, ['--flat-playlist', '-J', '--no-warnings', `ytsearch5:${j.artist} - ${j.title}`]));
      const hit = pickResult(found.entries, j.title);
      if (!hit) throw new Error('No good match');
      j.status = 'downloading'; onChange();
      fs.mkdirSync(tmpDir, { recursive: true });
      await exec(j, tools.ytdlp, ['-f', 'bestaudio[ext=m4a]/bestaudio', '--no-playlist', '--newline', '--no-warnings', '--write-thumbnail',
        ...(jsRuntime ? ['--js-runtimes', jsRuntime] : []), '-o', path.join(tmpDir, `dl${j.id}.%(ext)s`), `https://www.youtube.com/watch?v=${hit.id}`],
      (line) => { const m = /\[download\]\s+([\d.]+)%/.exec(line); if (m) { j.pct = Math.min(100, +m[1]); onChange(); } });
      const files = tmpFiles(j);
      const audio = files.find((f) => !IMG.test(f) && !f.endsWith('.part')), thumb = files.find((f) => IMG.test(f));
      if (!audio) throw new Error('The download did not finish');
      j.status = 'converting'; onChange();
      fs.mkdirSync(j.outDir, { recursive: true });
      out = freePath(j.outDir, safeName(`${j.artist} - ${j.title}`), taken);
      taken.add(out);
      part = out + '.part';
      await exec(j, tools.ffmpeg, ['-y', '-loglevel', 'error', '-i', audio,
        ...(thumb ? ['-i', thumb, '-map', '0:a', '-map', '1:v', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic'] : ['-map', '0:a']),
        ...(/\.m4a$/i.test(audio) ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '256k']),
        '-metadata', `title=${j.title}`, '-metadata', `artist=${j.artist}`, '-metadata', `album=${j.album || ''}`, '-f', 'ipod', part]);
      if (j.canceled) throw new Error('canceled');
      fs.renameSync(part, out);
      part = null;
      await onFinished(j, out);
      j.status = 'done';
      times.push(Date.now() - t0);
    } catch (e) {
      if (!j.canceled) { j.status = 'failed'; j.error = e.message; }
    } finally {
      if (part) fs.rmSync(part, { force: true });
      taken.delete(out);
      for (const f of tmpFiles(j)) fs.rmSync(f, { force: true });
      running--;
      pump();
      onChange();
    }
  }

  function pump() {
    while (!paused && running < 2) {
      const j = jobs.find((x) => x.status === 'waiting');
      if (!j) return;
      running++;
      work(j);
    }
  }

  return {
    // items: [{title, artist, album, playlistId, index, outDir}]
    add(items) {
      for (const it of items) jobs.push({ ...it, id: ++seq, status: 'waiting', pct: 0, error: '' });
      pump(); onChange();
    },
    has: (fn) => jobs.some(fn),
    setPaused(p) { paused = !!p; pump(); onChange(); },
    retry(id) { const j = jobs.find((x) => x.id === id && x.status === 'failed'); if (j) { Object.assign(j, { status: 'waiting', pct: 0, error: '' }); pump(); onChange(); } },
    // Stops everything not finished; finished songs stay listed.
    cancel() {
      for (const j of jobs) if (j.status !== 'done') { j.canceled = true; j.child?.kill(); }
      jobs = jobs.filter((j) => j.status === 'done');
      paused = false; onChange();
    },
    state() {
      return {
        paused,
        avgMs: times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0,
        jobs: jobs.map(({ id, title, artist, playlistId, index, status, pct, error }) => ({ id, title, artist, playlistId, index, status, pct, error })),
      };
    },
  };
}

module.exports = { createQueue, pickResult, safeName };
