const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const c = vm.createContext({ console });
for (const name of ['model', 'audio', 'film-scene', 'film-render', 'musicxml']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/' + name + '.js'), 'utf8'), c);
}
const { plan, frameState } = vm.runInContext('FilmRender', c);
const xml = vm.runInContext('MusicXML', c);
function score() {
  const s = c.newSong();
  s.bpm = 120;
  s.measures = [c.newMeasure(), c.newMeasure(), c.newMeasure()];
  s.measures[0].ts = [3, 4];
  s.measures[1].ts = [4, 4];
  return s;
}
const note = (dur = 4, ...frets) => ({ ...c.newBeat(dur), notes: frets.map((f, i) => c.newNote(i, f)) });
test('선택한 마디와 앞쪽 빈 마디, 변박, 쉼표의 영상 시계', () => {
  const s = score();
  s.measures[1].beats = [note(4), note(4, 3, 5)];
  const all = plan(s, { from: 0, to: 1, speed: 1 });
  assert.equal(all.played[0].t, 2);
  const clip = plan(s, { from: 1, to: 1, speed: 0.5 });
  assert.equal(clip.played[0].t, 1);
  assert.equal(frameState(clip, 0.5).notes.length, 0);
  assert.equal(frameState(clip, 1).notes.length, 2);
  assert.equal(frameState(clip, 2.1).notes.length, 0);
  assert.equal(clip.duration, 4.25);
});
test('영상 탭을 다시 열면 프렛 수정이 반영되고 편집 데이터는 그대로', () => {
  const s = score(),
    b = note(8, 0);
  s.measures[0].beats = [b];
  s.measures[0].check = true;
  const opts = { from: 0, to: 0, speed: 1 };
  const before = JSON.stringify(s),
    a = plan(s, opts);
  assert.equal(JSON.stringify(s), before);
  b.notes[0].f = 24;
  assert.equal(a.played[0].notes[0].f, 0);
  assert.equal(plan(s, opts).played[0].notes[0].f, 24);
  assert.equal(a.checks[0], 0);
});
test('첫 꾸밈음이 음수 시각으로 잘리지 않는다', () => {
  const s = score();
  s.measures[0].beats = [{ ...note(8, 1), grace: true }, note(4, 2)];
  const p = plan(s, { from: 0, to: 0, speed: 1 });
  assert.equal(p.played[0].t, 0);
  assert.equal(p.played[1].t, 0.07);
});
test('다섯잇단 5:4와 셋잇단 3:2가 이어질 때 재생 길이와 XML', () => {
  const s = score();
  const bs = (s.measures[0].beats = [
    ...Array.from({ length: 5 }, () => ({ ...note(32, 0), quint: true })),
    ...Array.from({ length: 3 }, () => ({ ...note(16, 1), trip: true })),
    note(4, 2)
  ]);
  assert.equal(c.beatTicks(bs[0]), 48);
  assert.equal(c.measureFill(s.measures[0]), 960);
  const p = plan(s, { from: 0, to: 0, speed: 1 });
  assert.equal(p.played[5].t, 0.25);
  assert.equal(p.played[8].t, 0.5);
  assert.equal((xml.exportSong(s).match(/<actual-notes>5/g) || []).length, 5);
  c.setBeatTicks(bs[0], 240);
  assert.equal(c.beatTicks(bs[0]), 240);
});
test('슬라이드가 같은 줄의 다음 프렛으로 이동하며 탐색 순서에 무관', () => {
  const s = score();
  const b = note(4, 2);
  b.notes[0].slide = 'to';
  s.measures[0].beats = [b, note(4, 9)];
  const p = plan(s, { from: 0, to: 0, speed: 1 });
  const pos = (t) => frameState(p, t).notes[0].pos;
  const mid = pos(0.445);
  assert.ok(pos(0) < mid && mid < pos(0.5));
  assert.equal(pos(0.445), mid);
});
test('스트로크 타브의 운지와 리듬으로 영상에 코드 표시', () => {
  const s = score();
  const chord = () => [2, 3, 2, 0].map((f, i) => c.newNote(i, f));
  s.measures[0].beats = [
    { ...c.newBeat(4), notes: chord() },
    { ...c.newBeat(8), notes: chord(), slash: true }
  ];
  const clip = plan(s, { from: 0, to: 0, speed: 1 });
  assert.deepEqual(Array.from(clip.beats, b => b.chord), ['D', '']);
  assert.deepEqual(Array.from(clip.beats, b => b.d), [0.5, 0.25]);
});
