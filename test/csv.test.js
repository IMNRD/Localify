// Pure logic test for CSV playlist import (no ffmpeg/electron needed).
const assert = require('assert');
const { parseCsv, matchCsv, cleanTitle } = require('../src/main/csv');

// parse
assert.deepStrictEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"multi\nline",z\n\n'), [['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', 'z']]);
assert.deepStrictEqual(parseCsv('Track name;Artist name\nA;B'), [['Track name', 'Artist name'], ['A', 'B']], 'semicolon separator');
assert.deepStrictEqual(parseCsv('a,b\n1;2,3'), [['a', 'b'], ['1;2', '3']], 'comma header keeps ; as text');
assert.deepStrictEqual(parseCsv('a,b\n1,'), [['a', 'b'], ['1', '']], 'trailing empty field');

// match
assert.strictEqual(cleanTitle('Café (feat. Someone) - Remastered 2011'), 'cafe');
assert.strictEqual(cleanTitle('(Intro)'), 'intro', 'fallback when cleaning empties the title');
assert.strictEqual(cleanTitle('夜に駆ける'), '夜に駆ける', 'non-Latin titles survive');
const tr = (id, title, artist, o = {}) => ({ id, title, artist, albumArtist: '', album: 'X', available: true, ...o });
const tracks = [
  tr('a1', 'Hello', 'Adele', { album: '25' }), tr('a2', 'Hello', 'Adele', { album: 'Live' }), tr('l1', 'Hello', 'Lionel Richie'),
  tr('c1', 'Café', 'Beyoncé'), tr('g1', 'Gone', 'Ghost', { available: false }), tr('f1', 'Duet', 'Singer A & Singer B'),
];
const rows = parseCsv(['Track name,Artist name,Album,Playlist name',
  'HELLO,Adele,25,Mix', 'Hello - Live,Adele,Live,Mix', 'Hello,Lionel Richie,,Mix', 'Hello,Nobody,,Mix',
  'Cafe (feat. Jay),"Beyonce, Jay",,Mix', 'Gone,Ghost,,Mix', 'Duet,Singer B,,Other', ',empty title,,Other'].join('\n'));
const [mix, other] = matchCsv(rows, tracks, 'file');
assert.strictEqual(mix.name, 'Mix');
assert.deepStrictEqual(mix.trackIds, ['a1', 'a2', 'l1', 'c1'], 'artist decides, album breaks ties, accents/case/suffixes ignored');
assert.deepStrictEqual(mix.missing, [{ title: 'Hello', artist: 'Nobody', album: '', index: 3 }, { title: 'Gone', artist: 'Ghost', album: '', index: 5 }], 'wrong artist and unavailable tracks are missing, with their row position');
assert.deepStrictEqual(mix.rows.map((x) => x.trackId), ['a1', 'a2', 'l1', null, 'c1', null], 'every row in CSV order with its track');
assert.strictEqual(mix.total, 6);
assert.deepStrictEqual([other.trackIds, other.total], [['f1'], 1], 'one shared artist is enough; rows without a title are skipped');

// grouping
const [solo] = matchCsv(parseCsv('Title,Artist\nHello,Adele'), tracks, 'My Export');
assert.deepStrictEqual([solo.name, solo.trackIds], ['My Export', ['a1']], 'file name when there is no playlist column');
const two = matchCsv(parseCsv('Track name,Artist name,Playlist name\nHello,Adele,B\nCafe,Beyonce,A\nHello,Lionel Richie,b'), tracks, 'f');
assert.deepStrictEqual(two.map((l) => [l.name, l.trackIds]), [['B', ['a1', 'l1']], ['A', ['c1']]], 'grouped by name, case-insensitive, first-seen order');
assert.throws(() => matchCsv(parseCsv('Name,Album\nx,y'), tracks, 'f'), /Track name/);
assert.throws(() => matchCsv(parseCsv('Title,Artist,Playlist\n' + Array.from({ length: 201 }, (_, i) => `t,a,p${i}`).join('\n')), tracks, 'f'), /200/);

// diff between two exports of a playlist
const { diffRows } = require('../src/main/csv');
const row = (title, artist, trackId = null) => ({ title, artist, album: '', trackId });
const d = diffRows([row('A', 'X', 't1'), row('B', 'X', null), row('C', 'X', 't3'), row('C', 'X', 't4')],
  [row('C (Remastered)', 'x', 'zz'), row('New', 'Y', 't9'), row('B', 'X', 't2'), row('Unmatched', 'Z')]);
assert.deepStrictEqual(d.rows.map((r) => r.trackId), ['t3', 't9', 't2', null], 'kept rows keep their old track; new matches fill gaps');
assert.strictEqual(d.added, 2, 'New and Unmatched are new rows');
assert.deepStrictEqual(d.insert, [1, 2], 'insert the new match and the row that only now has a track');
assert.deepStrictEqual(d.removed.map((r) => r.trackId), ['t1', 't4'], 'A and the second C are gone');

// Exportify file names, saved row keys, title index reuse
const { nameFromFile, rowKey } = require('../src/main/csv');
assert.strictEqual(nameFromFile('road_trip'), 'Road Trip');
assert.strictEqual(nameFromFile('rock_&_roll_(1)'), 'Rock & Roll (1)');
assert.strictEqual(nameFromFile('élan_vital'), 'Élan Vital');
assert.strictEqual(mix.rows[0].key, rowKey({ title: 'HELLO', artist: 'Adele' }), 'rows carry their key');
assert.deepStrictEqual(matchCsv(rows, tracks, 'file')[0].trackIds, mix.trackIds, 'same result when the title index is reused');
console.log('csv import tests passed');
