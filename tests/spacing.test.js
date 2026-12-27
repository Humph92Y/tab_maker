'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const ctx = require('./regress/evaluate').engine();
const P = ctx.P._test;
const model = vm.runInContext('TabSpacing', ctx);
function bar(xs, edge = 180) {
  return { x0: 0, x1: edge, beats: xs.map((x) => ({ x, notes: [{ s: 0, f: 3 }] })), rests: [] };
}
test('latent rhythm is scale invariant, bounded and only enabled for the trained range', () => {
  for (let n = 3; n <= 11; n++) {
    const gaps = Array.from({ length: n }, (_, i) => 12 + (i % 3) * 7);
    const t = model.predict(gaps, 1920);
    assert.deepEqual(
      t,
      model.predict(
        gaps.map((v) => v * 2),
        1920
      )
    );
    assert.equal(t.length, n);
    assert.equal(
      t.reduce((a, b) => a + b),
      1920
    );
  }
  for (const gs of [[10, 10], [1, 1, 0], [3, NaN, 4], new Array(12).fill(1)])
    assert.equal(model.predict(gs, 1920), null);
  assert.equal(model.predict([4, 4, 4], 1440), null);
});
test('unmarked regular TAB with compressed last gap stays a warning, not a measurement', () => {
  const m = bar([20, 66, 106, 146], 166);
  P.fitMeasure(m, 1920, [], 1, [4, 4]);
  assert.deepEqual(
    m.beats.map((b) => b.dur),
    [4, 4, 4, 4]
  );
  assert.ok(m.guessed && m.spaced && m.why.join('').includes('학습 모델'));
  assert.ok(m.beats.every((b) => b.guessDur && !b.measured));
});
test('measured length and known rest survive, and ambiguous notation bypasses the model', () => {
  for (const kind of ['rest', 'stem', 'diamond', 'other-meter', 'slash', 'grace']) {
    const m = bar([10, 50, 90, 130]);
    if (kind === 'rest') m.rests.push({ x: 150, dur: 8, known: true });
    if (kind === 'stem') Object.assign(m.beats[0], { measured: true, dur: 2, dot: true });
    if (kind === 'diamond') m.rhythmWarning = 'uncertain notehead';
    if (kind === 'slash') m.beats[0].slash = true;
    if (kind === 'grace') m.beats[0].grace = true;
    P.fitMeasure(m, 1920, [], 1, kind === 'other-meter' ? [2, 2] : [4, 4]);
    assert.ok(!m.why.join('').includes('학습 모델'), kind);
    if (kind === 'stem') {
      assert.equal(m.beats[0].dur, 2);
      assert.equal(m.beats[0].dot, true);
    }
    if (kind === 'rest') assert.equal(m.rests[0].dur, 8);
  }
});
const tab = { top: 120, bottom: 80, lines: [120, 112, 104, 96, 88, 80], sp: 8, x0: 0, x1: 200 };
const text = (x, y, str) => ({ x: x - 2, y, w: 4, h: 8, str });
test('counting annotation wins only when complete and geometrically aligned', () => {
  const counts = Array.from('1&2&3&4&', (s, i) => text(20 + i * 20, 125, s));
  const digits = [20, 60, 80, 120, 160].map((x) => text(x, 101, '5'));
  const parse = (row) => P.parseSystem(tab, null, digits.concat(row), [], {})[0];
  const m = parse(counts);
  P.fitMeasure(m, 1920, [], 1, [4, 4]);
  assert.deepEqual(
    Array.from(m.beats, (b) => b.dur),
    [4, 8, 4, 4, 8]
  );
  assert.ok(m.guessed && m.why.join('').includes('&'));
  assert.ok(!parse(counts.slice(1)).counts);
  assert.ok(!parse(counts.map((t) => ({ ...t, x: t.x + 8 }))).counts);
});
test('only a marked, chord-adjacent shaft is removed, never an ordinary measure boundary', () => {
  const staffLine = {
    x0: 96,
    x1: 96,
    y0: 76,
    y1: 123,
    w: 0,
    h: 47,
    cx: 96,
    cy: 99.5,
    n: 2,
    kind: 'S',
    lw: 0.7,
    pts: [[96, 76], [96, 123]]
  };
  const chord = [117, 109, 101].map((y) => text(105, y, '3'));
  const left = text(22, 93, '1'),
    arrow = text(96, 117, '\uEB78');
  const parse = (marks, v = staffLine) => P.parseSystem(tab, null, [left, ...marks], [v], {});
  assert.equal(parse(chord).length, 2);
  assert.equal(parse([...chord, arrow]).length, 1);
  assert.equal(parse([chord[0], arrow]).length, 2);
  assert.equal(parse([...chord, arrow], { ...staffLine, y1: 200, h: 124 }).length, 2);
});
