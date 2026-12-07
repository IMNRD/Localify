// Fetches the programs Localify uses to download songs (yt-dlp, ffmpeg) into tools/. Run by "startup\1 - Install Localify.bat".
// Versions are pinned and every file is checked against its SHA-256 before it is saved. To update: change url + sha256 together.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const TOOLS = [
  { file: 'yt-dlp.exe', url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe',
    sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c' },
  { file: 'ffmpeg.exe', url: 'https://github.com/GyanD/codexffmpeg/releases/download/7.1.1/ffmpeg-7.1.1-essentials_build.zip',
    sha256: '04861d3339c5ebe38b56c19a15cf2c0cc97f5de4fa8910e4d47e5e6404e4a2d4', inZip: 'ffmpeg-7.1.1-essentials_build/bin/ffmpeg.exe' },
];
const dir = path.join(__dirname, '..', 'tools');

async function main() {
  if (process.platform !== 'win32') {
    console.log('  Not Windows: install yt-dlp and ffmpeg with your package manager; Localify finds them on PATH.');
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const t of TOOLS) {
    const out = path.join(dir, t.file);
    if (fs.existsSync(out)) { console.log(`  ${t.file} is already installed`); continue; }
    console.log(`  Downloading ${t.file}...`);
    const r = await fetch(t.url);
    if (!r.ok) throw new Error(`Could not download ${t.file} (HTTP ${r.status})`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (crypto.createHash('sha256').update(buf).digest('hex') !== t.sha256) throw new Error(`${t.file} failed its checksum check, so it was not installed`);
    if (!t.inZip) { fs.writeFileSync(out, buf); continue; }
    const zip = out + '.zip';
    fs.writeFileSync(zip, buf);
    try {
      // tar.exe ships with Windows 10 (1803+) and reads zip files
      execFileSync('tar', ['-xf', zip, '-C', dir, '--strip-components=2', t.inZip]);
    } finally {
      fs.rmSync(zip, { force: true });
    }
    if (!fs.existsSync(out)) throw new Error(`Could not unpack ${t.file}`);
  }
}

main().catch((e) => { console.error('  ' + e.message); process.exit(1); });
