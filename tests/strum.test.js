const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const ctx = { console };
vm.runInNewContext(
  ['model', 'beam-model', 'rhythm-engine', 'pdfimport', 'tab-digits', 'raster-tab', 'strum-image']
    .map((n) => fs.readFileSync(path.join(__dirname, '../js/' + n + '.js'), 'utf8'))
    .join('\n') + ';this.P=PdfImport._test; this.I=StrumImage;',
  ctx
);

function exercise(sp, kind, pattern, vocal = true, withStem = true) {
  const { P } = ctx;
  const tab = {
    top: 15 * sp,
    bottom: 10 * sp,
    x0: 0,
    x1: 50 * sp,
    sp,
    lines: [15, 14, 13, 12, 11, 10].map((y) => y * sp)
  };
  const staff = vocal
    ? { ...tab, top: 30 * sp, bottom: 26 * sp, lines: [30, 29, 28, 27, 26].map((y) => y * sp) }
    : null;
  const shapes = [],
    texts = [];
  function shape(x, y, u, v, kind = 'S', n = 2, lw = 0.1, curve = false) {
    const s = {
      x0: x * sp,
      x1: u * sp,
      y0: y * sp,
      y1: v * sp,
      kind,
      n,
      lw: lw * sp,
      curve,
      cx: ((x + u) * sp) / 2,
      cy: ((y + v) * sp) / 2,
      w: (u - x) * sp,
      h: (v - y) * sp
    };
    s.pts = [
      [s.x0, s.y0],
      [s.x1, s.y1]
    ];
    shapes.push(s);
    return s;
  }
  function text(str, x, y) {
    texts.push({ str, x: (x - 0.33) * sp, y: (y - 0.35) * sp, h: sp, w: 0.66 * sp });
  }
  for (let s = 0; s < 4; s++) {
    text(String((s + 1) % 4), 5, 15 - s);
    text(String((s + 2) % 4), 37, 15 - s);
  }
  shape(5, 8.3, 5, 9.5);
  shape(37, 15.7, 37, 17.2);
  const xs = pattern.map((_, i) => 11 + i * 4);
  for (const x of xs) {
    if (kind === 'glyph') text('/', x + 0.33, 12.3);
    else if (kind === 'stroke') shape(x, 11.9, x + 1.24, 13.5, 'S', 2, 0.27);
    else {
      const t = shape(x, 11.9, x + 1.24, 13.5, 'F', 4);
      t.pts = [
        [x, 11.9],
        [x, 12.3],
        [x + 1.24, 13.5],
        [x + 1.24, 13.1]
      ].map((pt) => pt.map((q) => q * sp));
    }
    if (withStem) shape(x, 8.3, x, 11.9);
  }
  for (let lev = 0; lev < 2; lev++) {
    const beams = xs.filter((_, i) => pattern[i] >= 8 * 2 ** lev);
    if (!beams.length) continue;
    const y = 8.3 + 0.68 * lev;
    if (kind === 'stroke') shape(beams[0], y, beams.at(-1), y, 'S', 2, 0.34);
    else shape(beams[0], y, beams.at(-1), y + 0.34, 'F', 4);
  }
  // Misleading high notes at matching x positions must have no effect.
  if (vocal)
    for (const x of [5, 7, 11, 17, 28, 37]) {
      shape(x - 0.5, 27, x + 0.6, 27.9, 'F', 4, 0.1, true);
      shape(x + 0.5, 27, x + 0.5, 31);
    }
  const info = {};
  const [m] = P.parseSystem(tab, staff, texts, shapes, info);
  return { m, source: info.rhythmSource };
}
for (const kind of ['polygon', 'glyph', 'stroke'])
  test('mixed stems and slashes ' + kind, () => {
    for (const profile of ['generic', 'guitarpro', 'musescore']) {
      ctx.P.setProfile(profile);
      for (const scale of [4.5, 6, 10])
        for (const p of [
          [8, 8],
          [8, 16, 16],
          [16, 16, 8],
          [16, 16, 16, 16]
        ])
          for (const vocal of [false, true]) {
            const { m, source } = exercise(scale, kind, p, vocal);
            assert.equal(source, 'tab');
            assert.deepEqual(
              Array.from(m.beats, (b) => b.dur),
              [4, ...p, 4]
            );
            assert.equal(m.beats.filter((b) => b.slash).length, p.length);
            assert.ok(m.beats.every((b) => b.measured));
          }
    }
  });
test('isolated diagonal strokes are not rhythmic slashes', () => {
  ctx.P.setProfile('generic');
  assert.equal(exercise(6, 'stroke', [8, 8], false, false).m.beats.filter((b) => b.slash).length, 0);
});
test('vocal only or empty image cannot generate an exercise', () => {
  const data = new Uint8Array(300 * 130);
  for (let i = 0; i < 5; i++) data.fill(255, (20 + i * 9) * 300, (20 + i * 9) * 300 + 299);
  assert.throws(() => ctx.I.parse(data, 300, 130), /NO_STRUM/);
});
test('a repeat preserves voicing across a bar, uses independent notes and never pads the crop', () => {
  const song = ctx.I.toSong(
    [
      [
        {
          notes: [
            { s: 0, f: 2 },
            { s: 1, f: 3 },
            { s: 2, f: 2 },
            { s: 3, f: 0 }
          ],
          dur: 4
        }
      ],
      [{ slash: true, dur: 8 }]
    ],
    'test'
  );
  const [a, b] = song.measures.map((m) => m.beats[0]);
  assert.equal(ctx.tabChordName(song, a), 'D');
  assert.equal(ctx.tabChordName(song, b), 'D');
  assert.notEqual(a.notes[0].id, b.notes[0].id);
  assert.ok(a.dm && b.dm && b.slash);
  assert.ok(song.measures.every((m) => m.check && m.beats.length === 1));
});
test('synthetic raster with independent vocal staff and reversed beams', () => {
  const w = 280,
    h = 208,
    data = new Uint8Array(w * h);
  function rect(l, t, r, b, v = 255) {
    for (let y = t; y <= b; y++) data.fill(v, y * w + l, y * w + r + 1);
  }
  for (let i = 0; i < 5; i++) rect(5, 12 + 9 * i, 274, 12 + 9 * i);
  rect(34, 10, 36, 50);
  rect(34, 48, 152, 50);
  for (let i = 0; i < 6; i++) {
    const y = 95 + 14 * i;
    rect(5, y, 274, y);
    if (i < 4) {
      rect(28, y - 5, 36, y + 5);
      rect(30, y - 3, 34, y + 3, 0);
    }
  }
  rect(31, 165, 32, 190);
  for (const x of [86, 144, 222]) {
    rect(x, 133, x + 1, 190);
    for (let d = 0; d < 21; d++) rect(x + Math.round(0.8 * d), 134 - d, x + 4 + Math.round(0.8 * d), 134 - d);
  }
  rect(86, 186, 222, 190);
  rect(86, 177, 144, 181);
  const [m] = ctx.I.parse(data, w, h);
  assert.deepEqual(
    Array.from(m, (b) => b.dur),
    [4, 16, 16, 8]
  );
  assert.deepEqual(
    Array.from(m[0].notes, (n) => n.f),
    [0, 0, 0, 0]
  );
});
