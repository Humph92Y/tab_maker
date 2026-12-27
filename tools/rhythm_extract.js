// Label only correctly aligned columns of procedurally generated training PDFs.
const path = require('node:path'),
  fs = require('node:fs'),
  vm = require('node:vm');
const E = require('../tests/regress/evaluate'),
  c = E.engine(),
  pdf = require('../lib/pdf.min');
const { P } = c,
  api = P._test,
  decoder = vm.runInContext('RhythmDecoder', c);
const folder = path.join(process.argv[2], 'train');
const bare = [],
  plain = [];
async function extract(name) {
  const file = path.join(folder, name);
  const gt = JSON.parse(fs.readFileSync(file + '.json'));
  const doc = await pdf.getDocument({
    data: new Uint8Array(fs.readFileSync(file + '.pdf')),
    isEvalSupported: false,
    disableFontFace: true
  }).promise;
  let bar = 0,
    n = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const { texts, shapes } = await api.readPage(pdf, page);
    const staves = api.findStaves(shapes);
    for (const tab of staves.filter((s) => s.type === 'tab')) {
      const staff = staves.filter((s) => s.type === 'std' && s.bottom > tab.top).at(-1);
      const measures = api.parseSystem(tab, staff, texts, shapes, {});
      if (measures.length !== 2) throw Error('unexpected layout ' + name + ' ' + bar);
      for (const m of measures) {
        const [lens, notes] = gt[bar++];
        const items = m.beats.concat(m.rests).sort((a, b) => a.x - b.x);
        const observed = items.map((b) => (b.notes || []).map((z) => [z.s, z.f]).sort((a, b) => a[0] - b[0]));
        if (JSON.stringify(observed) !== JSON.stringify(notes)) continue;
        if (name === 'plain') {
          plain.push([items.map((b, j) => (items[j + 1]?.x ?? m.x1) - b.x), lens]);
          n++;
          continue;
        }
        // Mask the head distinction in aligned staves as extra bare-stem practice.
        if (m.rhythmSource === 'aligned-ink')
          for (const b of m.beats)
            if (b.dur === 4 || b.dur === 2) {
              b.bare = true;
              b.dur = 4;
            }
        const row = decoder.columns(m, name === 'compound' ? 1440 : 1920);
        if (
          !row ||
          row.base.some((d, j) => d !== lens[j] * 120 && !(row.features[j] && d * 2 === lens[j] * 120))
        )
          continue;
        row.features.forEach((x, j) => {
          if (x) bare.push([x, +(lens[j] >= 8)]);
        });
        n++;
      }
    }
  }
  console.log(name, n, 'aligned of', gt.length);
  if (bar !== gt.length) throw Error('missing measures');
  await doc.destroy();
}
(async () => {
  for (const k of ['plain', 'stems', 'chords', 'rests', 'paired', 'compound', 'vector']) await extract(k);
  fs.writeFileSync(path.join(process.argv[2], 'observed.json'), JSON.stringify({ bare, plain }));
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
