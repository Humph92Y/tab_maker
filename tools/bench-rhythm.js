// node tools/bench-rhythm.js DIR results.json plain paired stems chords rests compound vector
const fs = require('node:fs');
const E = require('../tests/regress/evaluate');
const app = E.engine(),
  pdf = require('../lib/pdf.min');
const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
async function run(name) {
  const prefix = process.argv[2] + '/' + name;
  const ref = JSON.parse(fs.readFileSync(prefix + '.json'));
  const { song } = await app.P.importPdf(pdf, new Uint8Array(fs.readFileSync(prefix + '.pdf')));
  const events = E.songEvents(song);
  let meter = song.ts;
  const rows = ref.map(([lengths, c], i) => {
    meter = song.measures[i]?.ts || meter;
    const ev = events[i]?.events || [];
    const rhythmGT = lengths.map((v, j) => [120 * v, c[j].length ? 'note' : 'rest']);
    const rhythmOut = ev.map((e) => [e.dur, e.type]);
    const fretGT = c.map((a) => a.map((b) => b.join(':')).sort());
    const fretOut = ev.map((e) => e.notes);
    const fret = eq(fretGT, fretOut);
    const rhythm =
      eq(meter, name === 'compound' ? [6, 8] : name === 'triple' ? [3, 4] : [4, 4]) &&
      eq(rhythmOut, rhythmGT);
    const flag = !!events[i]?.check;
    const dot = lengths.some((x) => [3, 6, 12].includes(x));
    let t = 0,
      hits = 0;
    for (const [d, kind] of rhythmGT) {
      if (ev.some((e) => e.type === kind && e.on === t && e.dur === d)) hits++;
      t += d;
    }
    return {
      n: i + 1,
      rhythm,
      fret,
      flag,
      exact: rhythm && fret,
      missNoFlag: !rhythm && !flag,
      gt: rhythmGT,
      got: rhythmOut,
      meter,
      dot,
      hits,
      fretGT,
      fretOut
    };
  });
  let stats = { name, expected: ref.length, found: events.length };
  for (const k of ['rhythm', 'fret', 'exact', 'flag', 'missNoFlag'])
    stats[k] = rows.filter((b) => b[k]).length;
  stats.hits = rows.reduce((n, b) => n + b.hits, 0);
  stats.dotRight = rows.filter((b) => b.dot && b.rhythm).length;
  stats.events = ref.reduce((n, b) => n + b[0].length, 0);
  if (events.length !== ref.length) process.exitCode = 1;
  console.log(JSON.stringify(stats));
  return { stats, rows };
}
(async () => {
  const out = {};
  for (const name of process.argv.slice(4)) {
    try {
      out[name] = await run(name);
    } catch (e) {
      console.log('Problem:', name, e.message.slice(0, 180));
      process.exitCode = 1;
    }
  }
  fs.writeFileSync(process.argv[3], JSON.stringify(out));
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
