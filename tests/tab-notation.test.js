// Entirely synthetic coordinates. No source score, file path or publisher is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const ctx = require('./regress/evaluate').engine();
const tab = vm.runInContext('TabNotation', ctx);
const P = ctx.P._test;
const staff = (type, y, sp = 6) => ({
  type,
  top: y,
  bottom: y - sp * (type === 'std' ? 4 : 5),
  sp,
  x0: 0,
  x1: 240
});
test('shared bracket separates simultaneous parts from successive systems', () => {
  const a = staff('std', 240),
    b = staff('tab', 180),
    c = staff('tab', 120),
    d = staff('tab', 60);
  const rows = tab.systems([a, b, c, d], [{ cx: 0, w: 0, y1: 240, y0: 90 }], []);
  assert.deepEqual(
    Array.from(rows, (r) => r.tabs.length),
    [2, 1]
  );
  const apart = tab.systems([b, c], [], []);
  assert.equal(apart.length, 2);
});
test('a letter alone, a lyric slash or a symbol on the vocal staff cannot enable this mode', () => {
  const t = staff('tab', 100);
  for (const str of ['c', '/', 'T', '∑', '3'])
    assert.equal(tab.signature([t], [{ str, h: 24, y: 88, x: 10 }]), false);
  assert.equal(tab.signature([t], [{ str: '\uf0f3', h: 24, y: 138, x: 10 }]), false);
  assert.equal(tab.signature([t], [{ str: '\uf0f3\uf0f3', h: 24, y: 88, x: 10 }]), true);
});
test('merged number strings require separate masking rectangles, an isolated two-digit fret survives', () => {
  const t = staff('tab', 100),
    text = { x: 10, y: 85, h: 7, w: 20, str: '1218' };
  const boxes = [10, 20].map((x) => ({ kind: 'F', n: 4, h: 4.8, w: 10, x0: x, x1: x + 10, y0: 85, cx: x + 5 }));
  assert.deepEqual(
    Array.from(tab.splitDigits(t, [text], boxes), (v) => v.str),
    ['12', '18']
  );
  assert.deepEqual(
    Array.from(tab.splitDigits(t, [{ ...text, str: '12' }], boxes.slice(0, 1)), (v) => v.str),
    ['12']
  );
});
test('beam classification from joined slash glyphs is invariant to scale, horizontal shift and spacing', () => {
  for (let i = 0; i < 256; i++) {
    const sp = 3.8 + (i % 19) * 0.36,
      offset = (i % 11) * 8;
    const t = { ...staff('tab', 150, sp), x0: offset, x1: offset + 45 * sp };
    t.lines = Array.from({ length: 6 }, (_, n) => 150 - sp * n);
    const y = (v) => 150 + sp * v,
      x = (v) => offset + v * sp;
    const stroke = (u, l, h) => ({
      kind: 'S',
      n: 2,
      x0: x(u),
      x1: x(u),
      cx: x(u),
      y0: y(l),
      y1: y(h),
      cy: y((l + h) / 2),
      w: 0,
      h: (h - l) * sp,
      lw: 0.13 * sp,
      pts: [
        [x(u), y(l)],
        [x(u), y(h)]
      ]
    });
    const beam = (u, v, l) => ({
      kind: 'F',
      n: 4,
      curve: false,
      x0: x(u),
      x1: x(v),
      cx: x((v + u) / 2),
      y0: y(l - 0.25),
      y1: y(l + 0.25),
      cy: y(l),
      w: (v - u) * sp,
      h: sp * 0.5,
      pts: [
        [x(u), y(l - 0.25)],
        [x(u), y(l + 0.25)],
        [x(v), y(l + 0.25)],
        [x(v), y(l - 0.25)]
      ]
    });
    const tx = (str, u, l, w, h) => ({ str, x: x(u), y: y(l), w: w * sp, h: h * sp });
    const texts = [
      tx('c', 1, -2, 1.5, 4),
      tx('4', 4.6, -3.5, 0.8, 1.17),
      tx('7', 4.6, -4.5, 0.8, 1.17),
      tx('Œ', 10, -2, 1.1, 4)
    ];
    const shapes = [stroke(5, -2.1, 0.55)];
    let u = 17;
    for (let block = 0; block < 2; block++) {
      const a = u,
        b = a + 2 + (i % 4) * 0.36,
        c = b + 1.65 + (i % 7) * 0.1;
      for (const p of [a, b, c]) shapes.push(stroke(p, -6.25, -2.66));
      if (i % 2) texts.push(tx('\uf0f3\uf0f3\uf0f3', a - 0.06, -2, c - a + 1.3, 4));
      else for (const p of [a, b, c]) texts.push(tx('\uf0f3', p - 0.06, -2, 1.3, 4));
      shapes.push(beam(a - 0.06, c + 0.06, -6.25), beam(b - 0.06, c + 0.06, -5.5));
      u += 12;
    }
    // A separate vocal layer is deliberately unrelated.
    texts.push(tx('Œ', 22, 11, 1, 4));
    const [m] = P.parseSystem(t, staff('std', 150 + 17 * sp, sp), texts, shapes, { embedded: true });
    P.fitMeasure(m, 1920, [], 1, [4, 4]);
    assert.equal(m.sum, 1920);
    assert.deepEqual(
      Array.from(m.beats, (b) => b.dur),
      [4, 8, 16, 16, 8, 16, 16]
    );
    assert.equal(m.rests.length, 1);
    assert.equal(m.beats.filter((b) => b.slash).length, 6);
  }
});
test('bare stem model does not change a rest, a measured flag or another meter', () => {
  for (const allowed of [true, false]) {
    const b = { x: 10, bare: true, dur: 4, notes: [{ s: 2, f: 5 }], measured: true };
    const m = { x1: 90, beats: [b], rests: [{ x: 50, dur: 2, known: true }], rhythmSource: 'embedded-tab' };
    P.fitMeasure(m, 1920, [], 1, allowed ? [4, 4] : [2, 2]);
    assert.equal(b.dur, allowed ? 2 : 4);
    assert.equal(m.rests[0].dur, 2);
    if (allowed) assert.ok(m.guessed && b.guessDur && !b.measured);
  }
  const fixed = {
    x1: 90,
    beats: [{ x: 10, dur: 8, notes: [{ s: 2, f: 5 }], measured: true }],
    rests: [],
    rhythmSource: 'embedded-tab'
  };
  P.fitMeasure(fixed, 1920, [], 1, [4, 4]);
  assert.equal(fixed.beats[0].dur, 8);
});
test('tempo changes and range playback share the same elapsed times in preview and audio', () => {
  const c = vm.createContext({ console });
  for (const n of ['model', 'audio', 'film-scene', 'film-render'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/' + n + '.js'), 'utf8'), c);
  const s = c.newSong();
  s.bpm = 120;
  s.ts = [4, 4];
  s.measures = [null, 60, null, 160].map((bpm) => ({
    ...c.newMeasure(),
    bpm,
    beats: [{ ...c.newBeat(1), notes: [c.newNote(0, 3)] }]
  }));
  const opts = { speed: 1, from: 0, to: 3 },
    a = c.playbackPlan(s, opts),
    film = vm.runInContext('FilmRender', c).plan(s, opts);
  assert.equal(a.total, 11.5);
  assert.equal(a.span(1440, 960), 1.5);
  assert.deepEqual(
    Array.from(film.bars, (b) => b.t),
    [0, 2, 6, 10]
  );
  assert.deepEqual(
    Array.from(film.played, (b) => b.d),
    [2, 4, 4, 1.5]
  );
  assert.equal(c.playbackPlan(s, { ...opts, from: 2, speed: 0.5 }).total, 11);
});
