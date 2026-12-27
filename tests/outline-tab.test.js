const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const ctx = require('./regress/evaluate').engine();
const { OutlineTab: O, RhythmEngine: R } = vm.runInContext('({ OutlineTab, RhythmEngine })', ctx);

function contour(cx, cy, w, h, paint) {
  const poly = Array.from({ length: 32 }, (_, i) => [
    cx + w / 2 * Math.cos(i * Math.PI / 16),
    cy + h / 2 * Math.sin(i * Math.PI / 16)
  ]);
  return { cx, cy, w, h, poly, n: 32, kind: 'F', curve: true, paint,
    x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
}

test('outline reader retains counters and excludes dots and off-string glyphs', () => {
  for (const sp of [4, 7.5, 12]) {
    const tab = { x0: 0, x1: 36 * sp, sp, top: 5 * sp, bottom: 0 };
    const shapes = [contour(12 * sp, 0, sp * 0.3, sp * 0.3, 7)];
    for (const [x, y] of [[4, 2], [8, 3.5], [16, 1]]) {
      shapes.push(contour(x * sp, y * sp, 0.58 * sp, 0.9 * sp, 4));
      shapes.push(contour(x * sp, y * sp, 0.32 * sp, 0.68 * sp, 4));
    }
    const result = O.detect(tab, shapes);
    assert.deepEqual(Array.from(result.notes, (n) => [n.s, n.f]), [[3, 0], [4, 0]]);
  }
});

test('open stems work in both directions, duplicate strokes remain quarters', () => {
  for (const sp of [4.8, 10, 13.2]) for (const dir of [1, -1]) {
    const tab = { x0: 0, x1: 22 * sp, top: 5 * sp, bottom: 0, sp };
    const beats = [5, 9].map((x) => ({ x: x * sp, notes: [{ s: 2 }] }));
    const shapes = [-0.16, 0.16, 4, 4].map((d) => {
      const x = (5 + d) * sp;
      const y0 = (dir === 1 ? 3.5 : 0.5) * sp;
      return { kind: 'S', x0: x, x1: x, cx: x, y0, y1: y0 + 2 * sp, w: 0, h: 2 * sp, n: 2 };
    });
    const texts = Object.assign([], { symbols: [] });
    const m = { beats, rests: [], x0: 0, x1: tab.x1 };
    assert.ok(R.recognize(tab, null, [m], texts, shapes, () => 0, () => 0));
    assert.deepEqual(beats.map((b) => b.dur), [2, 4]);
  }
});

test('spacing and missing time must agree before lengthening an ambiguous stem', () => {
  const ticks = (b) => 1920 / b.dur;
  for (const [gap, cap, expected] of [[3.4, 1920, 2], [2, 1920, 4], [3.4, 1440, 4], [3.4, 2400, 4]]) {
    const beats = [gap, 2, 1.6].map((gap) => ({ ev: 'strip-stem', dur: 4, gap }));
    const m = { unit: 2, beats, rests: [] };
    O.resolve(m, cap, ticks);
    assert.deepEqual(beats.map((b) => b.dur), [expected, 4, 4]);
    assert.equal(!!m.rhythmWarning, expected === 2);
  }
});

test('a strip needs anchored stems, even if a separate vocal staff has notes', () => {
  const m = { beats: [{ x: 40, notes: [{ s: 1 }] }], rests: [] };
  const tab = { top: 50, bottom: 0, sp: 10 };
  const vertical = [{ y0: 60, y1: 90, cx: 40 }];
  assert.equal(O.read(tab, [m], { zone: [], marks: [] }, { vertical }), false);
  assert.equal(m.beats[0].dur, undefined);
});

test('inline quarters with both stem directions do not merge with the staff below', () => {
  const tab = { x0: 0, x1: 300, top: 50, bottom: 0, sp: 10 };
  const beats = [1, 4, 2, 3].map((s, i) => ({ x: 45 + i * 30, notes: [{ s }] }));
  const shapes = beats.map(({ x, notes: [{ s }] }) => {
    const y0 = (s < 3 ? 5 : 46) - (s - 1) * 10;
    return { kind: 'S', x0: x, x1: x, cx: x, y0, y1: y0 + 29, w: 0, h: 29, n: 2 };
  });
  const texts = Object.assign([], { symbols: [] });
  const m = { beats, rests: [], x0: 0, x1: 175 };
  const end = { beats: [{ x: 230, notes: [{ s: 3 }] }], rests: [], x0: 175, x1: 300 };
  assert.ok(R.recognize(tab, null, [m, end], texts, shapes, () => 0, () => 0));
  assert.deepEqual(beats.map((b) => b.dur), [4, 4, 4, 4]);
  assert.equal(end.beats[0].dur, 1);
  assert.ok(end.rhythmWarning);
});

test('a dot limited to one voice may be discounted only with independent timing evidence', () => {
  for (const [eighth, cap, corrected] of [[2.1, 960, true], [0, 960, false], [2.1, 1440, false]]) {
    const b = { dur: 8, dot: true, partialDot: true, gap: 2.2, ev: 'strip-beam' };
    const m = { eighth, beats: [b, { dur: 8 }, { dur: 4 }], rests: [] };
    O.resolve(m, cap, (v) => 1920 / v.dur * (v.dot ? 1.5 : 1));
    assert.equal(!b.dot, corrected);
    assert.equal(!!m.rhythmWarning, corrected);
  }
});
