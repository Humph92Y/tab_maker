// Monophonic numeric TAB paired with a separate five-line music staff.
// No vocal rhythm is borrowed on the basis of proximity alone.
const RasterTab = (() => {
  // Count enclosed white components large enough to be a printed counter.
  // Applied only to disagreements on high-resolution digits.
  function hasCounter(at, r, y, sp) {
    const top = Math.floor(y - 0.47 * sp),
      h = Math.ceil(0.94 * sp),
      w = r.w + 2;
    const seen = new Uint8Array(w * h);
    for (let start = 0; start < w * h; start++) {
      if (seen[start]) continue;
      let size = 0,
        border = false;
      const stack = [start];
      while (stack.length) {
        const i = stack.pop();
        if (seen[i]) continue;
        seen[i] = 1;
        const x = i % w,
          j = Math.floor(i / w);
        if (at(x + r.a - 1, top + j) > 0.45) continue;
        size++;
        if (x === 0 || x === w - 1 || j === 0 || j === h - 1) border = true;
        if (x > 0) stack.push(i - 1);
        if (x < w - 1) stack.push(i + 1);
        if (j > 0) stack.push(i - w);
        if (j < h - 1) stack.push(i + w);
      }
      if (!border && size > sp * sp * 0.014) return true;
    }
    return false;
  }
  function linesAbove(at, w, tab, rows) {
    const before = rows.filter((y) => y < tab.top - tab.sp * 1.6 && y > tab.top - tab.sp * 18);
    for (let k = before.length - 5; k >= 0; k--) {
      const lines = before.slice(k, k + 5),
        sp = (lines[4] - lines[0]) / 4;
      if (
        sp < 6 ||
        sp / tab.sp < 0.45 ||
        sp / tab.sp > 1.3 ||
        lines.some((y, i) => Math.abs(y - lines[0] - i * sp) > 0.14 * sp)
      )
        continue;
      return { lines, top: lines[0], bottom: lines[4], sp };
    }
    return null;
  }
  function segments(at, w, h, tab, runs, digit) {
    const { lines, sp, top, bottom } = tab;
    const bars = runs(0, w - 1, (x) => {
      let n = 0;
      for (let y = Math.ceil(top); y < bottom; y++) if (at(x, y) > 0.35) n++;
      return n > (bottom - top) * 0.92;
    }).map((r) => r.c);
    const nearBar = (x) => bars.some((b) => Math.abs(x - b) < 0.3 * sp);
    const frets = [];
    for (let s = 0; s < 6; s++) {
      const y = lines[s];
      const parts = runs(0, w - 1, (x) => {
        let count = 0;
        for (let k = Math.ceil(y - 0.44 * sp); k < y + 0.44 * sp; k++)
          if (Math.abs(k - y) > 0.12 * sp && at(x, k) > 0.36) count++;
        return count >= Math.max(1, Math.round(sp * 0.12));
      }).filter((r) => r.w < sp * 0.87 && !nearBar(r.c));
      // Rejoin a thin hollow glyph before grouping adjacent digits.
      const digits = [];
      for (const r of parts) {
        const p = digits.at(-1);
        if (p && r.b - p.a < sp * 0.65 && r.a - p.b < sp * 0.36) {
          p.b = r.b;
          p.w = p.b - p.a + 1;
          p.c = (p.a + p.b) / 2;
        } else digits.push(r);
      }
      const read = (r, scale = 1) => {
        const px = [];
        for (let j = -4.5; j <= 4.5; j++)
          for (let i = -4.5; i <= 4.5; i++) {
            const x = r.c + (i * sp * scale) / 10,
              v = y + (j * sp * scale) / 10;
            const a = Math.floor(x),
              b = Math.floor(v),
              u = x - a,
              f = v - b;
            px.push(
              (at(a, b) * (1 - u) + at(a + 1, b) * u) * (1 - f) +
                (at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u) * f
            );
          }
        const prediction = digit(px);
        if (scale !== 1) return prediction;
        const alternatives = [prediction, read(r, 0.92), read(r, 1.08)];
        const freq = (f) => alternatives.filter((q) => q.f === f).length;
        if (sp >= 18 && freq(5) && freq(6)) return { f: hasCounter(at, r, y, sp) ? 6 : 5, prob: 0.7 };
        const top = alternatives.sort((a, b) => freq(b.f) - freq(a.f) || b.prob - a.prob)[0];
        return { ...top, prob: Math.min(top.prob, freq(top.f) / 3) };
      };
      for (let i = 0; i < digits.length; i++) {
        const r = digits[i];
        if (r.w < sp * 0.25) continue;
        // A numeral fits around one line. Clef letters span several lines,
        // while ledger lines and lower-case tablature often miss one side.
        const extent = runs(y - 0.51 * sp, y + 0.51 * sp, (k) => {
          for (let x = r.a; x <= r.b; x++) if (at(x, k) > 0.37) return true;
          return false;
        });
        if (!extent.length) continue;
        const height = (extent.at(-1).b - extent[0].a + 1) / sp;
        if (height > 0.96 || height < 0.68 || extent[0].a > y - sp * 0.22 || extent.at(-1).b < y + sp * 0.22)
          continue;
        const a = read(r);
        if (a.f === 10) continue;
        let x = r.c,
          f = a.f,
          prob = a.prob;
        const next = digits[i + 1];
        if (next && next.c - x < sp * 0.87 && next.w > sp * 0.25) {
          const b = read(next);
          if (b.f === 10 || f === 0 || f > 2 || 10 * f + b.f > 29) continue;
          f = 10 * f + b.f;
          x = (r.a + next.b) / 2;
          prob = Math.min(prob, b.prob);
          i++;
        }
        frets.push({ x, s, f, prob });
      }
    }
    const cols = [];
    for (const n of frets.sort((a, b) => a.x - b.x)) {
      const col = cols.at(-1);
      if (col && n.x - col.x < 0.42 * sp) col.notes.push(n);
      else cols.push({ x: n.x, notes: [n] });
    }
    return { bars, cols };
  }

  function stems(at, w, h, st, tab, runs, bars) {
    const { sp, top, bottom, lines } = st;
    const list = [];
    const low = Math.min(bottom + sp * 5.7, tab.top - tab.sp * 0.6, h - 1);
    for (let x = 0; x < w; x++) {
      if (bars.some((b) => Math.abs(b - x) < sp * 0.35)) continue;
      for (const r of runs(top - sp * 5.7, low, (y) => at(x, y) > 0.42)) {
        if (r.w < sp * 2.05 || r.w > sp * 5.9) continue;
        const p = list.at(-1);
        if (p && x - p.end < 2 && Math.abs(p.a - r.a) < sp * 0.64 && Math.abs(p.b - r.b) < sp * 0.64) {
          p.end = x;
          p.a = Math.min(p.a, r.a);
          p.b = Math.max(p.b, r.b);
        } else list.push({ ...r, start: x, end: x });
      }
    }
    return list.filter((v) => v.end - v.start < sp * 0.26).map((v) => ({ ...v, x: (v.start + v.end) / 2 }));
  }

  // Normalize from the far tip towards the notehead, in staff spaces.
  function beam(at, st, v, dir) {
    const { sp, lines } = st;
    const tip = dir > 0 ? v.a : v.b;
    const near = (x, y) => at(Math.round(x), Math.round(y));
    const band = (z) => {
      const y = tip + dir * z * sp;
      let best = 0;
      for (const side of [-1, 1]) {
        const strength = [0.32, 0.56, 0.81].reduce((a, q) => a + near(v.x + side * q * sp, y), 0) / 3;
        best = Math.max(best, strength);
      }
      if (lines.some((l) => Math.abs(l - y) < 0.083 * sp) && near(v.x - 1.8 * sp, y) && near(v.x + 1.8 * sp, y))
        return 0;
      return best;
    };
    const groups = [];
    for (let k = -3; k <= 25; k++) {
      const z = k * 0.08;
      if (band(z) < 0.6) continue;
      const p = groups.at(-1);
      if (p && k - p.last === 1) p.last = k;
      else groups.push({ first: k, last: k });
    }
    const bands = groups.filter((b) => b.last - b.first >= 1);
    if (!bands.length || bands[0].first > 4) return { count: 0, uncertain: false };
    const start = (bands[0].first + bands[0].last) * 0.04;
    let levels = 1;
    for (let i = 1; i < bands.length; i++) {
      if ((bands[i].first - bands[i - 1].last) * 0.08 > 0.7) break;
      levels++;
    }
    const ink = RhythmEngine.profile((z) => band(z + start));
    const reading = RhythmEngine.decide(ink, levels);
    if (reading.ml?.confidence > 0.985 && reading.ml.count > 0 && Math.abs(reading.ml.count - levels) === 1)
      reading.count = reading.ml.count;
    return reading;
  }

  function openHead(at, sp, v, dir) {
    // Look for a white center bounded on both sides by the oval.
    // Sample several rows because a staff line can cross the opening.
    const cx = v.x - dir * sp * 0.61,
      cy = dir > 0 ? v.b : v.a;
    const rows = new Set();
    for (let j = -2; j <= 2; j++) {
      const y = Math.round(cy + j * sp * 0.145);
      const ink = (x) => at(Math.round(cx + x * sp), y) > 0.4;
      if ([-0.14, 0, 0.14].filter((x) => !ink(x)).length < 2) continue;
      if ([-1, 1].every((side) => [0.27, 0.38, 0.5, 0.62, 0.72].some((r) => ink(side * r)))) rows.add(y);
    }
    return rows.size >= 2;
  }
  function read(at, w, h, tab, runs, digit) {
    const st = linesAbove(at, w, tab, tab.rows);
    if (!st) return null;
    const { cols, bars } = segments(at, w, h, tab, runs, digit);
    const vertical = stems(at, w, h, st, tab, runs, bars);
    const matches = [],
      used = new Set();
    // Pair a digit with a stem offset by the radius of its notehead.
    const { sp } = st;
    for (const col of cols) {
      if (col.notes.length !== 1) continue;
      const n = col.notes[0];
      const candidates = [];
      for (const v of vertical) {
        if (used.has(v)) continue;
        const dx = (v.x - col.x) / sp,
          dir = Math.sign(dx);
        if (Math.abs(dx) < 0.26 || Math.abs(dx) > 1.03) continue;
        const end = dir > 0 ? v.b : v.a;
        let body = 0;
        for (let k = -4; k <= 3; k++) {
          const y = Math.round(end + dir * k * sp * 0.12);
          if (st.lines.some((l) => Math.abs(l - y) < 0.09 * sp)) continue;
          for (const off of [0.25, 0.48, 0.71, 0.94]) body += at(Math.round(v.x - dir * off * sp), y);
        }
        if (body < 7) continue;
        candidates.push({
          v,
          dir,
          score: Math.abs(Math.abs(dx) - 0.62) + Math.abs((v.b - v.a) / sp - 3.5) * 0.09 - body * 0.013
        });
      }
      if (!candidates.length) continue;
      const { v, dir } = candidates.sort((a, b) => a.score - b.score)[0];
      used.add(v);
      const reading = beam(at, st, v, dir);
      const dur = !reading.count && openHead(at, sp, v, dir) ? 2 : 4 * 2 ** reading.count;
      matches.push({
        x: col.x,
        notes: [{ s: n.s, f: n.f }],
        dur,
        beam: reading,
        uncertain: n.prob < 0.8 || reading.uncertain,
        paired: true
      });
    }
    // A paired staff needs agreement in both directions. Reject sparse coincidences.
    if (matches.length < 4) return null;
    const first = matches[0].x,
      last = matches.at(-1).x;
    const inSpan = (x) => x >= first - sp && x <= last + sp;
    const extra = vertical.filter((v) => inSpan(v.x) && !used.has(v) && v.b - v.a > sp * 2.85);
    if (
      matches.length < 0.86 * cols.filter((c) => inSpan(c.x)).length ||
      extra.length > matches.length * 0.22 ||
      matches.length < 0.7 * cols.length
    )
      return null;
    const measures = [];
    let prev = -Infinity;
    for (const e of matches) {
      if (!measures.length || bars.some((x) => x > prev && x < e.x)) measures.push([]);
      measures.at(-1).push(e);
      prev = e.x;
    }
    return measures;
  }
  return { read, segments, stems, linesAbove };
})();
