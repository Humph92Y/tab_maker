// Local, human-verified entire scores only. Never publish the manifest or scores.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const layouts = ['paired', 'tab', 'vocal', 'strum', 'mixed'];
const families = ['vector', 'raster'].flatMap((format) => layouts.map((x) => format + '-' + x));
const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

function validate(entries) {
  const seen = new Set(),
    dev = new Set(),
    works = new Set();
  for (const d of entries) {
    if (!['dev', 'test'].includes(d.split) || !d.layout || !d.work || !d.digest || !families.includes(d.family))
      throw Error('Missing layout/work/file or unknown family and split');
    if (seen.has(d.digest)) throw Error('Duplicate input file');
    seen.add(d.digest);
    if (d.split === 'dev') {
      dev.add('w:' + d.work);
      dev.add('l:' + d.layout);
    }
  }
  const tests = entries.filter((d) => d.split === 'test');
  for (const d of tests) {
    if (dev.has('w:' + d.work) || dev.has('l:' + d.layout) || works.has(d.work))
      throw Error('Work or layout leakage: ' + d.work);
    works.add(d.work);
    if (d.real !== true || d.verifiedWhole !== true || !d.truth)
      throw Error('Only verified whole real scores can be test cases');
  }
  return tests;
}

// Compare every bar, including the event order, duration, flags, all strings
// and frets. Cumulative onset follows from this ordered duration sequence.
function signature(song) {
  if (!song.ts || !song.tuning || !song.measures?.length) throw Error('Incomplete score');
  let ts = song.ts;
  return song.measures.map((m) => {
    ts = m.ts || ts;
    return JSON.stringify([
      song.tuning,
      ts,
      m.beats.map((b) => [
        b.dur,
        Number(b.dot || 0),
        !!b.trip,
        !!b.quint,
        !!b.grace,
        !!b.slash,
        b.notes.map((n) => [n.s, n.f, !!n.dead, !!n.tie]).sort((a, b) => a[0] - b[0])
      ])
    ]);
  });
}
function score(truth, prediction) {
  const expected = signature(truth),
    got = prediction ? signature(prediction) : [];
  const exact = expected.filter((x, i) => got[i] === x).length;
  const total = Math.max(expected.length, got.length);
  return { exact, total, pass: got.length === expected.length && exact / total >= 0.9 };
}
function summarize(results) {
  const rows = families.map((family) => {
    const cases = results.filter((d) => d.family === family),
      docs = cases.length;
    const layouts = new Set(cases.map((d) => d.layout)).size,
      passed = cases.filter((d) => d.pass).length;
    return {
      family,
      docs,
      layouts,
      passed,
      errors: cases.filter((d) => d.error).length,
      exactBars: cases.reduce((n, d) => n + d.exact, 0),
      bars: cases.reduce((n, d) => n + d.total, 0),
      status: docs < 5 || layouts < 2 ? 'insufficient' : passed / docs >= 0.9 ? 'pass' : 'fail'
    };
  });
  const ready = rows.every((r) => r.status !== 'insufficient');
  return { rows, coverage: ready ? rows.filter((r) => r.status === 'pass').length / rows.length : null };
}
async function run(file) {
  const dir = path.dirname(file);
  const tests = validate(
    readJSON(file).map((d) => ({
      ...d,
      digest: crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.resolve(dir, d.file)))
        .digest('hex')
    }))
  );
  const results = [];
  if (tests.length) {
    const browser = await require('playwright-core').chromium.launch({ channel: 'chrome', headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
      await page.evaluate(() => {
        if (!window.pdfjsLib || typeof StrumImage === 'undefined' || typeof PdfImport === 'undefined')
          throw Error('Missing reader');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      });
      for (const d of tests) {
        const truth = readJSON(path.resolve(dir, d.truth));
        const bytes = fs.readFileSync(path.resolve(dir, d.file));
        const input = { data: bytes.toString('base64'), pdf: /\.pdf$/i.test(d.file) };
        const result = await page.evaluate(async ({ data, pdf }) => {
          const buf = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
          try {
            if (!pdf) return { song: await StrumImage.importImage(new File([buf], 'test')) };
            const r = await PdfImport.importPdf(window.pdfjsLib, buf, null, {
              readScans: StrumImage.readScans
            });
            return { song: r.song };
          } catch (e) {
            return { error: e.message };
          }
        }, input);
        results.push({ family: d.family, layout: d.layout, error: result.error, ...score(truth, result.song) });
      }
    } finally {
      await browser.close();
    }
  }
  const report = summarize(results);
  console.table(report.rows);
  console.log(
    report.coverage === null ? 'Insufficient evidence' : 'Type coverage ' + report.coverage * 100 + '%'
  );
  return report;
}
module.exports = { validate, signature, score, summarize, families };
if (require.main === module)
  run(process.argv[2]).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
