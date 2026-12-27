// Conditional evaluation of the shipped JS classifier. Do not count skipped
// profiles as successes or use any of these files as training data.
const fs = require('node:fs');
const vm = require('node:vm');
const pdfjs = require('../lib/pdf.min');
const suite = require('../tests/regress/evaluate');
const ctx = suite.engine();
const predict = vm.runInContext('RhythmEngine.predict', ctx);
const empty = () => ({ eligible: 0, profiles: 0, matched: 0 });
async function assess({ gt, pdf }) {
  const result = empty();
  const measures = (gt.measures || []).filter((m) => m.status === 'verified');
  const valid = (e) => e.type === 'note' && [4, 8, 16, 32].includes(e.value);
  for (const m of measures) result.eligible += m.events.filter(valid).length;
  if (!result.eligible) return result;
  let data;
  try {
    data = await ctx.P.importPdf(pdfjs, new Uint8Array(fs.readFileSync(pdf)), null, { collectBeams: true });
  } catch (err) {
    console.error(gt.id, err.message);
    return result;
  }
  const events = suite.songEvents(data.song);
  const samples = new Map((data.beamSamples || []).map((q) => [q.mi + '-' + q.bi, q.profile]));
  for (const bar of measures) {
    const mi = bar.n - 1,
      got = events[mi]?.events;
    if (!got || got.length !== bar.events.length || !bar.events.every((e, i) => e.on === got[i].on)) continue;
    bar.events.forEach((e, i) => {
      const profile = samples.get(mi + '-' + i);
      if (!valid(e) || !profile || got[i].type !== 'note') return;
      result.profiles++;
      if (4 * 2 ** predict(profile).count === e.value) result.matched++;
    });
  }
  return result;
}
async function main() {
  const docs = suite.loadCorpus(process.argv[2] || process.env.TAB_REGRESS_DIR);
  if (!docs.length) throw Error('Pass the directory with the verified .gt.json files and matching PDFs');
  const total = empty();
  for (const doc of docs) {
    const r = await assess(doc);
    console.log(doc.gt.id, r);
    for (const key of Object.keys(total)) total[key] += r[key];
  }
  console.log('Total', total);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
