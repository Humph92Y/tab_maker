// Heads and rests are anchors. An unmarked stem can be short or long.
// Scoring is local to a single bar. Train and run with the same features.
const RhythmDecoder = (() => {
  function columns(m, cap) {
    const items = m.beats.concat(m.rests).sort((a, b) => a.x - b.x);
    if (items.length < 2 || items.some((b) => !b.dur || b.trip || b.grace || b.quint || b.slash)) return null;
    const gaps = items.map((b, i) => (items[i + 1]?.x ?? m.x1) - b.x);
    if (gaps.some((x) => !(x > 0))) return null;
    const sum = (a) => a.reduce((s, v) => s + v, 0);
    const base = items.map((b) => (1920 / b.dur) * (b.dot === 2 ? 1.75 : b.dot ? 1.5 : 1));
    const width = sum(gaps),
      total = sum(base);
    const features = items.map((b, i) => {
      if (!b.bare) return null;
      const other = items.map((c, j) => (c.bare && i !== j ? gaps[j] : 0));
      const ratio = gaps[i] / width;
      return [
        ratio * items.length,
        gaps[i] / Math.max(...gaps),
        total / cap,
        (cap - total) / base[i],
        +!!b.dot,
        +(i === 0),
        +(i === items.length - 1),
        items.length / 8,
        sum(other) / width,
        Math.max(...other) / width,
        +(items[i + 1]?.notes === undefined),
        base[i] / cap,
        (ratio * cap) / base[i],
        sum(items.map((c) => +!!c.bare)) / 4
      ];
    });
    return { items, gaps, features, total, base };
  }

  function logits(values, model) {
    let x = values;
    for (const [i, [w, b]] of model.entries()) {
      x = w.map((row, k) => row.reduce((s, v, j) => s + v * x[j], b[k]));
      if (i + 1 < model.length) x = x.map((v) => Math.max(0, v));
    }
    return x;
  }

  function resolve(m, cap) {
    if (typeof RhythmWeights === 'undefined' || m.rhythmSource !== 'direct-ink') return;
    const c = columns(m, cap);
    if (!c || c.total >= cap || !c.features.some(Boolean)) return;
    const selected = [];
    for (const [i, x] of c.features.entries()) {
      if (!x || c.items[i].dur !== 4) continue;
      const probability = 1 / (1 + Math.exp(-logits(x, RhythmWeights.bare)[0]));
      if (probability > 0.8) selected.push(i);
    }
    if (!selected.length || selected.reduce((s, i) => s + c.base[i], c.total) !== cap) return;
    for (const i of selected) Object.assign(c.items[i], { dur: 2, guessDur: true, measured: false });
    m.rhythmWarning = '숫자 기둥과 간격으로 2분음표를 추정했어요. 원본과 비교하세요.';
  }
  return { columns, resolve, logits };
})();
