// Infer ONLY unmarked, ordinary 4/4 TAB. This is a guess even if all ticks fit.
// The trainer uses this same feature extraction. Neither frets nor file IDs are inputs.
const TabSpacing = (() => {
  function features(gaps) {
    const n = gaps.length;
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const log = gaps.map((x) => Math.log2(x));
    const core = log.slice(0, -1);
    const center = mean(core);
    const lo = Math.min(...core),
      hi = Math.max(...core);
    const spread = Math.sqrt(mean(core.map((v) => (v - center) ** 2)));
    const sum = gaps.reduce((a, b) => a + b, 0);
    const typical = Math.log2(16 / n);
    const end = log[n - 1] - center;
    return log.map((g, i) => {
      const others = core.filter((_, j) => i !== j);
      const near = others.reduce((v, t) => (Math.abs(t - g) < Math.abs(v - g) ? t : v), others[0]);
      return [
        typical,
        Math.log2((16 * gaps[i]) / sum),
        g - center,
        spread,
        hi - lo,
        lo - center,
        hi - center,
        end,
        +(i === n - 1),
        +(i === 0),
        g - near,
        others.filter((v) => Math.abs(v - g) < 0.18).length / (n - 1),
        i / (n - 1),
        g - log[Math.max(0, i - 1)],
        g - log[Math.min(n - 1, i + 1)]
      ];
    });
  }
  function logits(input, model) {
    let x = input;
    for (const [i, [weights, bias]] of model.layers.entries()) {
      x = weights.map((row, k) => row.reduce((s, v, j) => s + v * x[j], bias[k]));
      if (i < model.layers.length - 1) x = x.map((v) => Math.max(0, v));
    }
    return x;
  }
  function predict(gaps, cap, printed = false) {
    if (
      typeof SpacingWeights === 'undefined' ||
      cap !== 1920 ||
      gaps.length < 3 ||
      gaps.length > 11 ||
      gaps.some((x) => !Number.isFinite(x) || x <= 0)
    )
      return null;
    // At most one attack per quarter on average: use extra training on regular beat groupings.
    const model = gaps.length <= 4 ? SpacingWeights.regular :
      printed && typeof RhythmWeights !== 'undefined' ? RhythmWeights.print : SpacingWeights.general;
    // Maximize joint log likelihood among possible sixteenth-note totals, not greedy rounding.
    let paths = new Map([[0, { score: 0, ticks: [] }]]);
    for (const row of features(gaps)) {
      const scores = logits(row, model);
      const next = new Map();
      for (const [total, path] of paths) {
        for (let j = 0; j < model.values.length; j++) {
          const v = model.values[j],
            end = total + v,
            score = path.score + scores[j];
          if (end > 16 || (next.has(end) && next.get(end).score >= score)) continue;
          next.set(end, { score, ticks: [...path.ticks, v * 120] });
        }
      }
      paths = next;
    }
    return paths.get(16)?.ticks || null;
  }
  return { features, predict };
})();
if (typeof module !== 'undefined') module.exports = TabSpacing;
