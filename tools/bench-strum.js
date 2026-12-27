// stdin from bench_strum.py. Score all bars including rejected pages and extra detections.
const fs = require('node:fs'),
  vm = require('node:vm');
const ctx = {};
vm.runInNewContext(
  ['js/model.js', process.env.TAB_WEIGHTS || 'js/tab-digits.js', 'js/strum-image.js']
    .map((n) => fs.readFileSync(n, 'utf8'))
    .join('\n') + ';this.reader=StrumImage;',
  ctx
);
const corpus = JSON.parse(fs.readFileSync(0, 'utf8'));
const stats = {};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const { ink, w, h, gt, font, sp, vocal, pattern } of corpus) {
  let got = [];
  try {
    got = ctx.reader
      .parse(Buffer.from(ink, 'base64'), w, h)
      .map((m) => m.map((e) => [e.dur, e.notes?.map((n) => [n.s, n.f]) ?? null]));
  } catch (e) {
    if (e.message !== 'NO_STRUM') throw e;
  }
  if (process.argv.includes('--debug') && !same(gt, got))
    console.log(font, sp, JSON.stringify(gt), JSON.stringify(got));
  for (const key of ['all', font, 'sp' + sp, 'voice-' + vocal, pattern.join('-')]) {
    const row = (stats[key] ??= {
      pages: 0,
      exactPages: 0,
      bars: 0,
      exactBars: 0,
      rhythmBars: 0,
      voicingBars: 0
    });
    row.pages++;
    if (same(gt, got)) row.exactPages++;
    for (let i = 0; i < Math.max(gt.length, got.length); i++) {
      row.bars++;
      if (same(gt[i], got[i])) row.exactBars++;
      if (
        same(
          gt[i]?.map((b) => b[0]),
          got[i]?.map((b) => b[0])
        )
      )
        row.rhythmBars++;
      if (
        same(
          gt[i]?.map((b) => b[1]),
          got[i]?.map((b) => b[1])
        )
      )
        row.voicingBars++;
    }
  }
}
console.table(stats);
