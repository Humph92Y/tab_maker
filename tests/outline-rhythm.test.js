const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const app = require('./regress/evaluate').engine();
const {
  RhythmSymbols: S,
  RhythmDecoder: D,
  RhythmEngine: R
} = vm.runInContext('({RhythmSymbols,RhythmDecoder,RhythmEngine})', app);
const tab = { top: 50, bottom: 0, sp: 10, x0: 0, x1: 220 };
const note = (x, s = 2) => ({ x, notes: [{ s, f: 2 }], dur: 4 });
const glyph = (label, x, y, w = 4) => ({ x, y, w, label });
test('a round dot survives rescaling and re-encoding; a long stroke does not match', () => {
  for (const r of [1, 2.7, 30]) {
    const circle = Array.from({ length: 64 }, (_, i) => [
      95 + r * Math.cos((i * Math.PI) / 32),
      r * Math.sin((i * Math.PI) / 32)
    ]);
    assert.equal(S.classify([circle]), 'dot');
  }
  assert.equal(
    S.classify([
      [
        [0, 0],
        [0, 3],
        [64, 3],
        [64, 0]
      ]
    ]),
    null
  );
});
test('glyph outlines, even for whitespace code points, use individual PDF text origins', () => {
  const cmds = Array.from({ length: 64 }, (_, i) => ({
    cmd: i ? 'lineTo' : 'moveTo',
    args: [Math.cos((i * Math.PI) / 32), Math.sin((i * Math.PI) / 32)]
  }));
  const resources = new Map([
    ['font', { name: 'ABC+Emmentaler' }],
    ['font_path_A', cmds],
    ['font_path_B', cmds]
  ]);
  const ops = { beginText: 1, setFont: 2, setTextMatrix: 3, showText: 4 };
  const c = S.collector({ commonObjs: resources }, ops);
  const send = (op, args) => c.op(op, args, [2, 0, 0, 2, 1, 1]);
  send(2, ['font', 10]);
  send(3, [1, 0, 0, 1, 11, 15]);
  send(4, [
    [{ fontChar: 'A', unicode: ' ', width: 200 }, -100, { fontChar: 'B', unicode: '\t', width: 200 }]
  ]);
  assert.equal(c.symbols.length, 2);
  assert.equal(c.symbols[0].x, 23);
  assert.equal(c.symbols[1].x, 29);
  assert.equal(c.symbols[1].label, 'dot');
});
test('same dot in a chord is not a double dot, and dotted rests have their own anchor', () => {
  const b = note(40);
  b.notes.push({ s: 3, f: 2 });
  const m = { x0: 0, x1: 220, beats: [b, note(110)], rests: [] };
  S.finish(
    tab,
    [m],
    [
      glyph('ts6', 4, 25),
      glyph('ts8', 4, 11.7),
      glyph('dot', 49, 35),
      glyph('dot', 49, 25),
      glyph('rest8', 75, 25, 7),
      glyph('dot', 85, 25)
    ]
  );
  assert.equal(m.tsMark.join('/'), '6/8');
  assert.equal(b.dot, true);
  assert.equal(m.beats[1].dot, undefined);
  assert.equal(m.rests.length, 1);
  assert.equal(m.rests[0].dot, true);
  assert.equal(m.rests[0].dur, 8);
});
test('a flag requires both the correct stem and the correct endpoint', () => {
  const v = { cx: 25, y0: 10, y1: 40 };
  const f = glyph('flag16', 25, 40);
  assert.equal(S.flag([f], v, 1, 10), f);
  assert.equal(S.flag([f], v, -1, 10), undefined);
  assert.equal(S.flag([glyph('flag8', 43, 40)], v, 1, 10), undefined);
});
test('a different vocal onset sequence never supplies TAB durations', () => {
  const m = { beats: [note(32), note(77)], rests: [], x0: 0, x1: 150 };
  assert.equal(S.aligned(tab, [m], [glyph('head4', 30, 20), glyph('head4', 50, 40)], {}), false);
  assert.equal(m.rhythmSource, undefined);
});
test('a detached rhythm row keeps its own reader, even near an inline dot', () => {
  const beats = [20, 50, 80, 110].map((x) => note(x, 5));
  const texts = [];
  texts.symbols = [glyph('dot', 28, 5)];
  const shapes = beats.map((b) => ({
    kind: 'S',
    x0: b.x,
    x1: b.x,
    cx: b.x,
    y0: -36,
    y1: -5,
    w: 0,
    h: 31,
    n: 2,
    lw: 1
  }));
  assert.equal(
    R.recognize(
      tab,
      null,
      [{ x0: 0, x1: 135, beats, rests: [] }],
      texts,
      shapes,
      () => 0,
      () => 0
    ),
    false
  );
});
test('learned stem resolution never retimes explicit notes, flags or rests', () => {
  const m = {
    rhythmSource: 'direct-ink',
    x1: 190,
    beats: [note(20), { ...note(80), dur: 8 }],
    rests: [{ x: 145, dur: 8 }]
  };
  const original = JSON.stringify(m);
  D.resolve(m, 1920);
  assert.equal(JSON.stringify(m), original);
});
test('a plausible bare half note is marked for review and the explicit notes remain fixed', () => {
  const b = { ...note(20), bare: true };
  const m = { rhythmSource: 'direct-ink', x1: 196, beats: [b, note(92), note(144)], rests: [] };
  D.resolve(m, 1920);
  assert.equal(b.dur, 2);
  assert.equal(b.guessDur, true);
  assert.ok(m.rhythmWarning);
  assert.equal(m.beats[1].dur, 4);
  assert.equal(m.beats[2].dur, 4);
});

test('source preview reopens once with browser fonts and releases both documents', async () => {
  let released = 0,
    opened = 0;
  const close = async () => {
    released++;
  };
  const doc = { getData: async () => new Uint8Array([42]), destroy: close };
  const pdf = {
    getDocument(opts) {
      opened++;
      assert.equal(opts.data[0], 42);
      assert.equal(opts.disableFontFace, undefined);
      assert.equal(opts.isEvalSupported, false);
      return { promise: Promise.resolve({ getPage: async (n) => n, destroy: close }) };
    }
  };
  const preview = app.P._test.previewDocument(pdf, doc);
  assert.equal(opened, 0);
  assert.deepEqual(await Promise.all([preview.getPage(1), preview.getPage(2)]), [1, 2]);
  await preview.destroy();
  assert.equal(opened, 1);
  assert.equal(released, 2);
  await assert.rejects(preview.getPage(1));
});
