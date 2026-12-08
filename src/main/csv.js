// Reads a playlist CSV (e.g. a TuneMyMusic export) and matches its rows to tracks already in the library. No network.

// RFC 4180-style: quoted fields may hold separators, newlines and "" escapes. Separator is ';' only when the header has no ','.
function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const head = text.slice(0, 4096).split(/[\r\n]/)[0];
  const sep = !head.includes(',') && head.includes(';') ? ';' : ',';
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') f += c;
      else if (text[i + 1] === '"') { f += '"'; i++; } else q = false;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "Song (feat. X) - Remastered 2011" -> "song"; falls back to the whole title if cleaning empties it.
function cleanTitle(s) {
  const p = plain(s);
  const c = words(p.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/\s+(feat|ft)\.?\s.*$/, ''));
  return c || words(p);
}
const plainWords = (s) => words(plain(s));
const artists = (s) => plain(s).split(/\s*(?:,|&|;|\/|\bfeat\.?\s|\bft\.?\s)\s*/).map(words).filter(Boolean);

const HEADERS = {
  title: ['trackname', 'title', 'track', 'song', 'songname'],
  artist: ['artistname', 'artistnames', 'artist', 'artists'],
  album: ['album', 'albumname'],
  playlist: ['playlistname', 'playlist'],
};
const cut = (s, n) => String(s || '').trim().slice(0, n);

// rows: output of parseCsv (first row = header). tracks: library tracks. fallbackName: used when there is no playlist column.
// Returns [{name, total, trackIds, rows:[{title, artist, album, trackId|null}], missing:[{title, artist, album, index}]}]
// in first-seen order; index = the row's position within its playlist, so downloads can be put back in CSV order.
// The title index is built once per tracks array, so checking many CSVs against one library stays fast.
const titleIndex = new WeakMap();
function byTitleOf(tracks) {
  if (titleIndex.has(tracks)) return titleIndex.get(tracks);
  const byTitle = new Map();
  for (const t of tracks) {
    if (!t.available) continue;
    const k = cleanTitle(t.title);
    if (!byTitle.has(k)) byTitle.set(k, []);
    byTitle.get(k).push(t);
  }
  titleIndex.set(tracks, byTitle);
  return byTitle;
}

function matchCsv(rows, tracks, fallbackName) {
  const header = (rows[0] || []).map((h) => plain(h).replace(/[^a-z]/g, ''));
  const col = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))]));
  if (col.title < 0 || col.artist < 0) throw new Error('This CSV needs "Track name" and "Artist name" columns');

  const byTitle = byTitleOf(tracks);

  const lists = new Map();
  for (const r of rows.slice(1)) {
    const title = cut(r[col.title], 200), artist = cut(r[col.artist], 200);
    if (!title) continue;
    const name = cut(col.playlist >= 0 && r[col.playlist], 100) || cut(fallbackName, 100) || 'Imported playlist';
    const key = name.toLowerCase();
    if (!lists.has(key)) {
      if (lists.size >= 200) throw new Error('This CSV has more than 200 playlists');
      lists.set(key, { name, total: 0, trackIds: [], rows: [], missing: [] });
    }
    const l = lists.get(key);
    const index = l.total++;
    const want = new Set(artists(artist));
    const albumRaw = col.album >= 0 ? cut(r[col.album], 200) : '';
    const album = plainWords(albumRaw);
    const hits = (byTitle.get(cleanTitle(title)) || []).filter((t) => artists(`${t.artist},${t.albumArtist || ''}`).some((a) => want.has(a)));
    const hit = hits.find((t) => album && plainWords(t.album) === album) || hits[0];
    l.rows.push({ title, artist, album: albumRaw, trackId: hit ? hit.id : null, key: rowKey({ title, artist }) });
    if (hit) l.trackIds.push(hit.id); else l.missing.push({ title, artist, album: albumRaw, index });
  }
  return [...lists.values()];
}

// Same song = same cleaned title + artist text. Rows from matchCsv carry it as `key` so it isn't recomputed.
function rowKey(r) { return r.key || cleanTitle(r.title) + '|' + plainWords(r.artist); }

// Exportify names files like "road_trip.csv": turn that back into "Road Trip".
const nameFromFile = (s) => s.replace(/_+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

// Compares the rows seen last time with a new export of the same playlist. Rows that stayed keep the track they
// already had (e.g. a downloaded song). Returns the new rows, how many rows are new, which rows now have a track
// they didn't have before (to insert), and the old rows that are gone.
function diffRows(old, next) {
  const pool = new Map();
  for (const r of old) { const k = rowKey(r); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(r); }
  let added = 0;
  const insert = [];
  const rows = next.map((r, i) => {
    const prev = pool.get(rowKey(r))?.shift();
    if (!prev) added++;
    const trackId = prev?.trackId || r.trackId;
    if (trackId && !prev?.trackId) insert.push(i);
    return { ...r, trackId };
  });
  return { rows, added, insert, removed: [...pool.values()].flat() };
}

module.exports = { parseCsv, matchCsv, cleanTitle, plainWords, rowKey, diffRows, nameFromFile };
