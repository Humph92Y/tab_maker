// Usage: [TAB_ENGINE_ROOT=...] node tools/bench-spacing.js DIR dev | test lily strokes
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const E = require('../tests/regress/evaluate');
const app = E.engine(),
  pdf = require('../lib/pdf.min');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const folder = process.argv[2];
async function score(name) {
  const src = path.join(folder, name);
  const labels = JSON.parse(fs.readFileSync(src + '.json'));
  const { song } = await app.P.importPdf(pdf, new Uint8Array(fs.readFileSync(src + '.pdf')));
  const events = E.songEvents(song);
  const m = {
    name,
    expected: labels.length,
    found: events.length,
    empty: 0,
    frets: 0,
    rhythm: 0,
    exact: 0,
    flags: 0,
    ml: 0,
    attacks: 0,
    correctLength: 0,
    correctOnset: 0
  };
  const rows = [];
  // Extra silent bars count as structural errors. Don't shift the following chord controls.
  const list = events.filter((b, i) => {
    const empty = !b.events.some((e) => e.notes.length);
    if (empty) m.empty++;
    if (b.check) m.flags++;
    if (song.measures[i].checkWhy?.some((s) => s.includes('학습 모델'))) m.ml++;
    return name !== 'strokes' || !empty;
  });
  let meter = song.ts;
  for (let i = 0; i < labels.length; i++) {
    const [lens, cols] = labels[i];
    if (song.measures[i]?.ts) meter = song.measures[i].ts;
    const ev = list[i]?.events || [];
    const fret = eq(
      ev.map((e) => e.notes),
      cols.map((c) => c.map((n) => n.join(':')).sort())
    );
    const ref = lens.map((v) => v * 120);
    const rhythm =
      eq(
        ev.map((e) => e.dur),
        ref
      ) && eq(meter, [4, 4]);
    if (fret) m.frets++;
    if (rhythm) m.rhythm++;
    if (fret && rhythm) m.exact++;
    let on = 0;
    for (let j = 0; j < lens.length; j++) {
      m.attacks++;
      if (ev[j]?.dur === ref[j]) m.correctLength++;
      if (ev[j]?.on === on) m.correctOnset++;
      on += ref[j];
    }
    rows.push({ bar: i + 1, fret, rhythm, exact: fret && rhythm, got: ev.map((e) => e.dur), ref });
  }
  console.log(JSON.stringify(m));
  return { summary: m, rows };
}
(async () => {
  const result = {};
  for (const name of process.argv.slice(3)) result[name] = await score(name);
  if (process.env.SPACING_RESULTS) fs.writeFileSync(process.env.SPACING_RESULTS, JSON.stringify(result));
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
