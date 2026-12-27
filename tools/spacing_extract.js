// Collect observed positions from generated PDFs. Only exact digit matches may supply labels.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const pdf = require('../lib/pdf.min');
const P = require('../tests/regress/evaluate').engine().P;
const file = path.join(process.argv[2], 'train');
const truth = JSON.parse(fs.readFileSync(file + '.json'));
async function run() {
  const doc = await pdf.getDocument({
    data: new Uint8Array(fs.readFileSync(file + '.pdf')),
    isEvalSupported: false
  }).promise;
  const api = P._test;
  api.setProfile(P.detectSource((await doc.getMetadata()).info));
  const rows = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const { texts, shapes } = await api.readPage(pdf, page);
    const tabs = api.findStaves(shapes).filter((x) => x.type === 'tab');
    for (const tab of tabs) {
      const measures = api.parseSystem(tab, null, texts, shapes, {});
      if (measures.length !== 2) continue;
      const system = Math.round((782 - tab.top) / 98);
      if (system < 0 || system >= 8 || Math.abs(tab.top - (782 - system * 98)) > 1) continue;
      measures.forEach((m, k) => {
        const [lengths, notes] = truth[(i - 1) * 16 + 2 * system + k];
        const got = m.beats.map((b) => b.notes.map((n) => [n.s, n.f]).sort((a, b) => a[0] - b[0]));
        if (JSON.stringify(notes) !== JSON.stringify(got)) return;
        const gaps = m.beats.map((b, j) => (m.beats[j + 1]?.x ?? m.x1) - b.x);
        if (gaps.every((g) => g > 0)) rows.push([gaps, lengths]);
      });
    }
    page.cleanup();
  }
  await doc.destroy();
  if (rows.length !== truth.length) throw Error('Unexpected number of matching bars: ' + rows.length);
  console.log('Training bars', rows.length, 'of', truth.length);
  fs.writeFileSync(file + '.observed.json', JSON.stringify(rows));
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
