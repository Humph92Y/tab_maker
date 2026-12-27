const test = require('node:test'),
  assert = require('node:assert/strict');
const { validate, score, summarize, families } = require('../tools/coverage');
const a = {
  work: 'work1',
  digest: 'unique',
  layout: 'abc',
  family: 'vector-strum',
  real: true,
  verifiedWhole: true,
  truth: 'local',
  split: 'test'
};
test('coverage keeps development files, correlated editions and partial labels out', () => {
  const dev = { ...a, split: 'dev', digest: 'other' };
  assert.throws(() => validate([a, a]));
  assert.throws(() => validate([dev, { ...a, work: 'other' }]));
  assert.throws(() => validate([a, { ...dev, layout: 'another' }]));
  for (const flag of ['real', 'verifiedWhole']) assert.throws(() => validate([{ ...a, [flag]: false }]));
  assert.equal(validate([dev]).length, 0);
});
test('missing types or lack of distinct layouts prevents a coverage claim', () => {
  const pass = { layout: 'a', exact: 20, total: 20, pass: true };
  const rows = families.flatMap((family) => Array.from({ length: 5 }, () => ({ ...pass, family })));
  assert.equal(summarize(rows).coverage, null);
  rows.forEach((d, i) => {
    if (i % 2) d.layout = 'b';
  });
  assert.equal(summarize(rows.slice(1)).coverage, null);
  assert.equal(summarize(rows).coverage, 1);
  rows[0] = { ...rows[0], pass: false, exact: 0, error: 'NO_TAB' };
  assert.equal(summarize(rows).coverage, 0.9);
  assert.equal(summarize(rows).rows[0].errors, 1);
});
test('an unreadable file, extra bar, wrong fret, wrong duration or missing slash counts against score', () => {
  const song = {
    tuning: 'standard',
    ts: [4, 4],
    measures: [{ beats: [{ dur: 4, slash: true, notes: [{ s: 1, f: 4 }] }] }]
  };
  assert.ok(score(song, song).pass);
  assert.deepEqual(score(song, null), { exact: 0, total: 1, pass: false });
  assert.equal(score(song, { ...song, measures: song.measures.concat(song.measures) }).pass, false);
  for (const diff of [{ notes: [{ s: 1, f: 3 }] }, { dur: 8 }, { slash: false }]) {
    const copy = structuredClone(song);
    Object.assign(copy.measures[0].beats[0], diff);
    assert.equal(score(song, copy).exact, 0);
  }
});
