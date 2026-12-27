// Read frets printed as filled contours instead of PDF text. All geometry
// is local to one six-line staff; the staff above it may be a vocal part.
const OutlineTab = (() => {
  function digit(paths) {
    const grid = RhythmSymbols.sample(paths);
    if (!grid) return null;
    let values = [grid.aspect, ...grid.pixels.map((x) => x / 9)];
    for (const layer of FretModel) {
      const z = layer.b.slice();
      values.forEach((a, i) => {
        if (a) for (let k = 0; k < z.length; k++) z[k] += a * layer.w[i][k];
      });
      values = layer === FretModel.at(-1) ? z : z.map((x) => Math.max(0, x));
    }
    const top = Math.max(...values);
    const label = values.indexOf(top);
    const prob = 1 / values.reduce((a, x) => a + Math.exp(x - top), 0);
    return label < 10 && prob >= 0.8 ? label : null;
  }

  function detect(tab, shapes) {
    const { sp, top, bottom, x0, x1 } = tab;
    const zone = shapes.filter((v) => v.cx >= x0 && v.cx <= x1 &&
      v.cy > bottom - sp * 5 && v.cy < top + sp);
    const groups = new Map();
    for (const v of zone) {
      if (v.kind !== 'F' || v.paint == null || (!v.curve && v.n < 3)) continue;
      if (!groups.has(v.paint)) groups.set(v.paint, []);
      groups.get(v.paint).push(v);
    }
    const digits = [], marks = [];
    for (const group of groups.values()) {
      for (const v of group) {
        if (v.h < sp * 0.58 || v.h > sp * 1.8 || v.w < sp * 0.11 || v.w > sp * 1.45 ||
            (!v.curve && v.n <= 5) || v.cy < bottom - sp * 0.2) continue;
        // Preserve counters (e.g. 0/6/8); adjacent glyphs can share a paint.
        const parts = group.filter((q) => q.x0 >= v.x0 - 0.01 && q.x1 <= v.x1 + 0.01 &&
          q.y0 >= v.y0 - 0.01 && q.y1 <= v.y1 + 0.01).map((q) => q.poly || q.pts);
        const s = Math.round((top - v.cy) / sp);
        if (v.h >= sp && v.cx < x0 + sp * 9) {
          const label = RhythmSymbols.classify(parts);
          const n = label?.startsWith('ts') ? +label.slice(2) : digit(parts);
          if (n != null) marks.push({ label: 'ts' + n, y: v.cy, x: v.x0, w: v.w });
        }
        if (v.h > 1.17 * sp || v.w > sp || s < 0 || s > 5 ||
            Math.abs(top - s * sp - v.cy) > sp * 0.21) continue;
        const f = digit(parts);
        if (f == null) continue;
        digits.push({ s, f, x: v.cx, xl: v.x0, xr: v.x1, h: v.h, dead: false, paren: false, harm: false });
      }
    }
    if (!digits.length) return null;
    // A stacked meter can have both centers close to string lines.
    const mid = (top + bottom) / 2;
    const meter = marks.filter((v) => Math.abs(v.y - mid) < sp * 1.25 && marks.some((w) =>
      Math.abs(w.x + w.w / 2 - v.x - v.w / 2) < sp * 0.22 &&
      Math.abs(w.y - v.y) > sp && Math.abs(w.y + v.y - 2 * mid) < sp * 0.28));
    digits.sort((a, b) => a.s - b.s || a.xl - b.xl);
    const notes = [];
    for (const n of digits) {
      if (meter.some((v) => Math.abs(v.x + v.w / 2 - n.x) < sp * 0.2 &&
          Math.abs(v.y - (top - n.s * sp)) < sp * 0.24)) continue;
      const p = notes.at(-1);
      if (p && p.s === n.s && p.xr >= n.xr) continue;
      if (p && p.s === n.s && n.xl - p.xr < sp * 0.25 && n.xl >= p.xr - sp * 0.03 &&
          (p.f === 1 || (p.f === 2 && n.f <= 4)) && Math.abs(n.h - p.h) < sp * 0.12) {
        p.f = 10 * p.f + n.f;
        p.xr = n.xr;
        p.x = (p.xl + p.xr) / 2;
      } else notes.push(n);
    }
    return notes.length ? { notes, zone, marks: meter } : null;
  }

  function read(tab, measures, { zone, marks }, g) {
    const { sp, bottom } = tab;
    const stems = g.vertical.filter((v) => v.y1 < bottom - 0.1 * sp &&
      v.y1 > bottom - 1.6 * sp && v.y0 > bottom - 5 * sp);
    const beats = measures.flatMap((m) => m.beats);
    const pairs = beats.map((b) => {
      const near = stems.filter((v) => Math.abs(v.cx - b.x) < sp * 0.27);
      return near.sort((a, c) => Math.abs(a.cx - b.x) - Math.abs(c.cx - b.x))[0];
    });
    if (!beats.length || pairs.filter(Boolean).length < beats.length * 0.52) return false;
    const ink = RhythmSymbols.fromPaths(tab, zone).filter((t) => {
      if (t.label !== 'dot') return true;
      if (t.h >= sp * 0.4 || Math.abs(t.w - t.h) > sp * 0.05) return false;
      // Repeat dots sit in the two spaces flanking the middle of the TAB.
      const x = t.x + t.w / 2;
      return !measures.some((m) => Math.abs(m.x1 - x) < sp * 0.95 &&
        Math.abs(Math.abs(t.y - bottom - sp * 2.5) - sp) < sp * 0.1);
    });
    for (const [i, b] of beats.entries()) {
      const v = pairs[i];
      b.measured = true;
      if (!v) {
        b.dur = 1;
        b.ev = 'no-stem';
        continue;
      }
      const beam = g.read(v, -1);
      const flag = !beam && RhythmSymbols.flag(ink, v, -1, sp);
      b.dur = beam ? 4 * 2 ** beam.count : flag ? +flag.label.slice(4) : 4;
      b.ev = beam ? 'strip-beam' : flag ? 'strip-flag' : 'strip-stem';
      if (beam) b.beamReading = beam;
    }
    RhythmSymbols.finish(tab, measures, ink.concat(marks));
    // Some engravers use identical stems for quarters and halves. Estimate
    // quarter spacing within this line, excluding bar-end margins and dots.
    const gaps = [], eighths = [];
    for (const m of measures) {
      for (const [i, b] of m.beats.entries()) {
        const next = m.beats[i + 1];
        b.gap = ((next?.x ?? m.x1) - b.x) / sp;
        if (b.dot && b.notes.length > 1) {
          const dots = ink.filter((t) => t.label === 'dot' && t.x > b.x &&
            t.x < Math.min(b.x + sp * 2.7, next?.x ?? m.x1));
          b.partialDot = dots.length > 0 && dots.length < b.notes.length;
        }
        if (b.ev === 'no-stem' && next) {
          // At the attack of a sustained bass, the other voice may start
          // with a rest. A displaced symbol is a cue, not a new attack.
          b.layered = zone.some((v) => v.curve && v.kind === 'F' &&
            v.h > sp * 1.1 && v.h < sp * 2.5 && v.w > sp * 0.4 && v.w < sp &&
            Math.abs(v.cx - b.x) < sp * 0.52 &&
            b.notes.every((n) => Math.abs(v.cy - (tab.top - n.s * sp)) > sp));
        }
        if (!next || b.dot) continue;
        if (b.ev === 'strip-stem' || b.layered) gaps.push(b.gap);
        if (b.dur === 8) eighths.push(b.gap);
      }
    }
    gaps.sort((a, b) => a - b);
    eighths.sort((a, b) => a - b);
    const eighth = eighths.length >= 3 && eighths[Math.floor(eighths.length / 2)];
    // In polyphony a stem from another voice can occupy an eighth slot.
    // Exclude a separate short cluster only with enough beamed references.
    const longer = gaps.filter((d) => d > eighth * 1.18);
    const samples = eighth && longer.length >= 2 ? longer : gaps;
    const consistent = samples.length === 2 && samples[1] < 1.1 * samples[0];
    const unit = (samples.length >= 3 || consistent) && samples[Math.floor((samples.length - 1) * 0.25)];
    for (const m of measures) {
      m.unit = unit;
      m.eighth = eighth;
      m.rhythmSource = 'outline-strip';
      if (m.beats.some((b) => b.ev === 'no-stem' || b.beamReading?.uncertain))
        m.rhythmWarning = '기둥 또는 빔이 불분명해요. 길이를 확인하세요.';
    }
    return true;
  }

  function resolve(m, cap, tk) {
    if (m.rests.length || m.beats.length < 2) return;
    const total = m.beats.reduce((sum, b) => sum + tk(b), 0);
    if (total === cap) return;
    const edits = [];
    for (const b of m.beats) {
      const ratio = m.unit ? b.gap / m.unit : 0;
      // Distinguish a dot on a held voice from a dot on the entire column.
      const half = b.ev === 'strip-stem' && ratio > 1.36 && ratio < 2.2;
      const sameEighth = m.eighth && Math.abs(b.gap / m.eighth - 1) < 0.16;
      if (b.layered && (sameEighth || Math.abs(ratio - 1) < 0.12)) {
        edits.push({ b, dur: sameEighth ? 8 : 4, dot: false });
      } else if (half && (!b.dot || ratio > 1.52)) {
        edits.push({ b, dur: 2, dot: b.dot && !b.partialDot });
      } else if (b.partialDot && b.dur === 8 && sameEighth) {
        edits.push({ b, dur: 8, dot: false });
      }
    }
    // Require independent spacing evidence AND an exact meter fit. Never
    // distribute a shortfall over all beats, particularly in a pickup.
    const delta = edits.reduce((sum, { b, dur, dot }) => sum + tk({ ...b, dur, dot }) - tk(b), 0);
    if (!edits.length || total + delta !== cap) return;
    for (const { b, dur, dot } of edits) Object.assign(b, { dur, dot, guessDur: true });
    m.rhythmWarning = '음표 간격과 박자 합으로 길이를 추정했어요. 겹친 성부와 긴 음을 확인하세요.';
  }
  return { detect, read, resolve, digit };
})();
