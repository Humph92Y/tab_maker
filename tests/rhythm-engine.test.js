const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const c = { console };
vm.runInNewContext(
  ['model', 'beam-model', 'rhythm-engine', 'pdfimport', 'tab-digits', 'raster-tab', 'strum-image']
    .map((n) => fs.readFileSync(path.join(__dirname, '../js/' + n + '.js'), 'utf8'))
    .join('\n') + ';this.E=RhythmEngine;this.P=PdfImport;this.I=StrumImage',
  c
);
const { P, E } = c;

test('offline model separates 0–3 beams at unseen offsets and warns on conflicts', () => {
  for (const count of [0, 1, 2, 3]) {
    const ink = E.profile((z) =>
      Array.from({ length: count }, (_, k) => Math.abs(z - 0.04 - k * 0.61) < 0.17).some(Boolean) ? 0.93 : 0.02
    );
    assert.equal(E.predict(ink).count, count);
    assert.equal(E.decide(ink, count).uncertain, false);
    assert.equal(E.decide(ink, (count + 1) % 4).uncertain, true);
  }
});

function synthetic(sp, dir, levels, slope, width, style) {
  const tab = {
    top: 15 * sp,
    bottom: 10 * sp,
    sp,
    x0: 0,
    x1: 48 * sp,
    lines: Array.from({ length: 6 }, (_, i) => (15 - i) * sp)
  };
  const shapes = [],
    texts = [];
  function add(points, kind = 'S', lw = 0.1) {
    const pts = points.map((p) => p.map((v) => v * sp));
    const xx = pts.map((p) => p[0]),
      yy = pts.map((p) => p[1]);
    const x0 = Math.min(...xx),
      x1 = Math.max(...xx),
      y0 = Math.min(...yy),
      y1 = Math.max(...yy);
    shapes.push({
      pts,
      x0,
      x1,
      y0,
      y1,
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
      w: x1 - x0,
      h: y1 - y0,
      n: pts.length,
      kind,
      lw: lw * sp
    });
  }
  const n = 4 * 2 ** levels;
  const pitch = 39 / (n - 1),
    x = (i) => 4 + i * pitch;
  for (let i = 0; i < n; i += 4) {
    const tip = (j) => (dir < 0 && slope === 0 ? 10.5 : 12.5 + dir * 4 + (j - 1.5) * slope);
    for (let j = 0; j < 4; j++) {
      const y = (dir < 0 && slope === 0 ? 14 : 12) + ((i / 4 + j) % 2);
      texts.push({ str: String(j), x: (x(i + j) - 0.3) * sp, y: (y - 0.35) * sp, w: 0.6 * sp, h: sp });
      add([
        [x(i + j), y + dir * 0.53],
        [x(i + j), tip(j)]
      ]);
    }
    for (let k = 0; k < levels; k++) {
      const a = x(i),
        b = x(i + 3),
        l = tip(0) - dir * k * 0.66,
        r = tip(3) - dir * k * 0.66;
      if (style === 'stroke')
        add(
          [
            [a, l],
            [b, r]
          ],
          'S',
          width
        );
      else
        add(
          [
            [a, l - width / 2],
            [a, l + width / 2],
            [b, r + width / 2],
            [b, r - width / 2]
          ],
          'F'
        );
    }
    add(
      [
        [x(i), 18],
        [x(i + 3), 18]
      ],
      'S',
      0.065
    );
  }
  const ctx = {};
  const ms = P._test.parseSystem(tab, null, texts, shapes, ctx);
  assert.equal(ctx.rhythmSource, 'tab-local');
  assert.equal(ms.length, 1);
  assert.deepEqual(
    Array.from(ms[0].beats, (b) => b.dur),
    Array(n).fill(4 * 2 ** levels)
  );
  assert.equal(P._test.meterSample(ms[0]), 1920);
}

test('360 generated bars through the actual vector system reader, with lines and polygons', () => {
  for (const sp of [4, 6.5, 8, 11, 13])
    for (const dir of [1, -1])
      for (const levels of [1, 2, 3])
        for (const slope of [-0.26, 0, 0.18])
          for (const width of [0.26, 0.39])
            for (const style of ['stroke', 'filled']) synthetic(sp, dir, levels, slope, width, style);
});

test('unmeasured or missing stems do not turn an implausible duration sum into a time signature', () => {
  const sample = (beats) => P._test.meterSample({ beats, rests: [] });
  assert.equal(sample([...Array(12).fill({ dur: 1 }), ...Array(4).fill({ dur: 16 })]), 0);
  assert.equal(sample([{ dur: 1, ev: 'no-stem' }, { dur: 4 }]), 0);
  assert.equal(sample([{ dur: 4 }, { dur: 4, guessDur: true }]), 0);
  assert.equal(sample([{ dur: 4 }, { dur: 4 }, { dur: 4 }]), 1440);
});

test('voice merge validates each simultaneous onset and retains the longer sustain', () => {
  const st = { sp: 10, bottom: 0, top: 40 };
  function combine(bad, lead = false) {
    const m = {
      x0: 0,
      x1: 110,
      rests: [],
      beats: [20, 40, 60, 80].map((x, i) => ({ x, notes: i % 2 ? [{ s: 0 }] : [{ s: 0 }, { s: 5 }] }))
    };
    const byBeat = new Map(
      m.beats.map((b, i) => [
        b,
        {
          sounds:
            i % 2
              ? [{ y: 42, dir: 1, dur: 4 }]
              : [
                  { y: 42, dir: 1, dur: 4 },
                  { y: 4, dir: -1, dur: bad ? 4 : 2 }
                ]
        }
      ])
    );
    const rests = lead
      ? [
          { x: 3, y: 37, w: 5, str: String.fromCharCode(157) },
          { x: 4, y: 3, w: 5, str: String.fromCharCode(157) }
        ]
      : [];
    return [E.mergeVoices(m, st, rests, byBeat, [lead ? 5 : 4, 4]), m];
  }
  const [ok, m] = combine(false, true);
  assert.equal(ok, true);
  assert.equal(m.rests[0].dur, 4);
  assert.equal(m.beats[0].notes[1].holdTicks, 960);
  assert.equal(m.beats[0].dur, 4);
  const [failed, bad] = combine(true);
  assert.equal(failed, false);
  assert.ok(bad.beats.every((b) => !b.dur));
});

test('publisher labels are independent of software, filename or generic PDF library', () => {
  const info = { Producer: 'Guitar Pro 8', Author: '악보바다' };
  assert.equal(P.detectPublisher(info), 'akbobada');
  assert.equal(P.detectSource(info), 'guitarpro');
  assert.equal(P.detectPublisher(null, [{ str: 'www.akbobada.com' }]), 'akbobada');
  assert.equal(P.detectPublisher({ Creator: 'Guitar Pro 8', Title: 'test', Producer: 'PDFium' }), null);
  assert.equal(P.detectPublisher({ Author: '악보나라' }), null);
});

test('a blank bar flagged by the reader remains visible in review', () => {
  const s = c.newSong();
  s.measures = [c.newMeasure()];
  s.measures[0].check = true;
  assert.equal(c.measureProblem(s, 0), 'check');
});

test('raster reader requires matching stems, skips the clef, and distinguishes hollow heads', () => {
  const w = 360,
    h = 258;
  function scan(offset) {
    const data = new Uint8Array(w * h);
    function box(l, t, r, b, v = 255) {
      for (let y = t; y <= b; y++) data.fill(v, y * w + l, y * w + r + 1);
    }
    for (let y = 34; y <= 82; y += 12) box(4, y, w - 4, y);
    for (let y = 132; y <= 232; y += 20) box(4, y, w - 4, y);
    box(10, 142, 12, 220);
    for (let i = 0; i < 4; i++) {
      const xx = 65 + i * 75,
        x = xx + offset;
      box(xx - 5, 164, xx + 5, 180);
      box(xx - 3, 166, xx + 3, 178, 0);
      box(x + 7, 23, x + 8, 64);
      box(x - 7, 59, x + 6, 69);
      if (!i) box(x - 3, 62, x + 3, 66, 0);
    }
    return c.I.parse(data, w, h);
  }
  assert.throws(() => scan(26), /NO_STRUM/);
  const measures = scan(0);
  assert.deepEqual(
    Array.from(measures[0], (b) => b.dur),
    [2, 4, 4, 4]
  );
  assert.ok(measures[0].every((b) => b.notes[0].s === 2 && b.notes[0].f === 0));
  const song = c.I.toSong(measures, 'exercise');
  assert.equal(song.view.strumChords, false);
  assert.ok(song.measures[0].check);
});
