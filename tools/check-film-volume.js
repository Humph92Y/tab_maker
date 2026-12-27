// Optional Chrome smoke test. Run with playwright-core installed and Chrome available.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => {
      // Observe Web Audio nodes without replacing the engine or changing system volume.
      window.outputNodes = [];
      const create = AudioContext.prototype.createGain;
      AudioContext.prototype.createGain = function () {
        const node = create.call(this);
        window.outputNodes.push(node);
        return node;
      };
      window.renderCount = 0;
      const start = OfflineAudioContext.prototype.startRendering;
      OfflineAudioContext.prototype.startRendering = function () {
        window.renderCount++;
        return start.call(this);
      };
    });
    const waitForLevel = (level) => page.waitForFunction(
      (target) => Math.abs(window.outputNodes.at(-1)?.gain.value - target) < .002, level
    );
    const playhead = () => page.inputValue('#filmSeek').then(Number);
    const set = (value) => page.locator('#filmVolume').evaluate((el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.setInputFiles('#pdfInput', path.resolve(__dirname, '../tests/fixtures/chords-Bravura.pdf'));
    await page.locator('#busy.hidden').waitFor({ state: 'attached' });
    await page.click('#openFilm');
    assert.equal(await page.inputValue('#filmVolume'), '25');
    await page.click('#filmPlay');
    await waitForLevel(.25);
    const pos = await playhead();
    await set(12);
    await waitForLevel(.12);
    await page.click('#filmMute');
    await waitForLevel(0);
    assert.equal(await page.isChecked('#filmSound'), false);
    await page.click('#filmMute');
    await waitForLevel(.12);
    assert.ok((await playhead()) > pos);
    assert.equal(await page.evaluate(() => window.renderCount), 1);
    assert.equal(await page.inputValue('#vol'), '80');
    await page.click('#filmClose');
    await page.reload();
    await page.click('#openFilm');
    assert.equal(await page.inputValue('#filmVolume'), '12');
    assert.deepEqual(errors, []);
    console.log('Film volume OK');
  } finally {
    await browser.close();
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
