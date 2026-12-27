// 실제 악보를 포함하지 않는 도형 단위 회귀 검사.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./regress/evaluate').engine().P._test;
test('PDF.js가 묶음을 나눠도 빔의 네 꼭짓점이 유지된다', async () => {
  const OPS = { constructPath: 1, fill: 2, moveTo: 3, lineTo: 4, closePath: 5 };
  const page = {
    getTextContent: async () => ({ items: [] }),
    getOperatorList: async () => ({
      fnArray: [1, 1, 2],
      argsArray: [
        [[3], [0, 0]],
        [
          [4, 4, 4, 5],
          [30, 5, 30, 8, 0, 3]
        ],
        []
      ]
    })
  };
  const r = await P.readPage({ OPS }, page);
  assert.equal(r.shapes.length, 1);
  assert.equal(r.shapes[0].n, 4);
});
test('기본 길이가 모호한 트레몰로 X는 추정할 때도 경고를 남긴다', () => {
  const m = {
    rests: [],
    beats: [1, 2].map((x) => ({ x, notes: [{ dead: true }], dur: 4, tremolo: 2, measured: true }))
  };
  P.fitMeasure(m, 1920, [], 1);
  assert.equal(m.sum, 1920);
  assert.ok(m.guessed);
  assert.ok(m.beats.every((b) => b.guessDur));
  const plain = { rests: [], beats: [{ x: 1, notes: [{ dead: true }], dur: 4, measured: true }] };
  const errors = [];
  P.fitMeasure(plain, 1920, errors, 1);
  assert.equal(plain.beats[0].dur, 4);
  assert.equal(errors.length, 1);
});
test('위치 증거가 없는 음은 길이가 모자라도 점을 붙이지 않는다', () => {
  const m = { rests: [], beats: [{ x: 1, notes: [{}], dur: 8, measured: true }] };
  P.fitMeasure(m, 360, [], 1);
  assert.equal(m.sum, 240);
  m.beats[0].dotCandidate = true;
  P.fitMeasure(m, 360, [], 1);
  assert.equal(m.sum, 360);
  assert.ok(m.guessed);
});
