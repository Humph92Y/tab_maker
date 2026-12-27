// Legacy music fonts encode rests, repeat strokes and dead heads as characters.
// Require their scale and position on the six lines, not a title or publisher.
const TabNotation = (() => {
  const restValues = new Map([
    ['∑', 1],
    ['\uf0ee', 2],
    ['Œ', 4],
    ['‰', 8],
    ['\uf0e4', 16]
  ]);
  const isStroke = (s) => /^[\uf0f3]+$/.test(s);
  const large = (t, sp) => t.h > 3.15 * sp && t.h < 5 * sp;
  function signature(tabs, texts) {
    return tabs.some((tab) => {
      const { sp, top, bottom, x0, x1 } = tab;
      const row = texts.filter(
        (t) => t.y < top + sp * 0.3 && t.y > bottom - sp * 0.5 && t.x > x0 && t.x < x1 && large(t, sp)
      );
      const centered = row.filter((t) => Math.abs(t.y - top + 2 * sp) < 0.4 * sp);
      return (
        centered.some((t) => isStroke(t.str) || t.str === '\uf0ee') ||
        (centered.some((t) => t.str === 'c' || t.str === 'Œ') && centered.some((t) => t.str === '∑'))
      );
    });
  }
  // A common left bar and a single conductor staff indicate simultaneous TAB parts.
  function systems(staves, shapes, texts) {
    const rows = [];
    for (const s of staves) {
      const last = rows.at(-1);
      if (s.type === 'std') {
        const label = texts.find(
          (t) =>
            /^\d{1,4}$/.test(t.str) &&
            t.x >= s.x0 - s.sp &&
            t.x <= s.x0 + 3 * s.sp &&
            t.y > s.top + s.sp * 0.25 &&
            t.y < s.top + 4 * s.sp
        );
        rows.push({ std: s, tabs: [], number: label ? +label.str : null });
        continue;
      }
      const prev = last?.tabs.at(-1) || last?.std;
      const linked =
        prev &&
        Math.abs(s.x0 - prev.x0) < 2 * s.sp &&
        Math.abs(s.x1 - prev.x1) < 2 * s.sp &&
        shapes.some(
          (v) =>
            Math.abs(v.cx - s.x0) < s.sp &&
            v.w < s.sp * 0.35 &&
            v.y1 >= prev.bottom - s.sp * 0.4 &&
            v.y0 <= s.top + s.sp * 0.4
        );
      if (linked) last.tabs.push(s);
      else rows.push({ tabs: [s] });
    }
    return rows;
  }
  function tacet(st, shapes) {
    const { sp, top, bottom, x0, x1 } = st;
    const xs = [
      x0,
      ...shapes
        .filter(
          (v) =>
            !v.curve &&
            v.w < sp * 0.4 &&
            Math.abs(v.y1 - top) < 0.28 * sp &&
            Math.abs(v.y0 - bottom) < 0.28 * sp &&
            v.cx > x0 + sp &&
            v.cx < x1 + sp * 0.25
        )
        .map((v) => v.cx)
        .sort((a, b) => a - b)
    ];
    const bars = xs.filter((x, i) => !i || x - xs[i - 1] > sp);
    return bars
      .slice(1)
      .map((x, i) => ({
        x0: bars[i],
        x1: x,
        beats: [],
        rests: [{ dur: 1, x: (x + bars[i]) / 2, known: true }],
        rhythmWarning: '기타 파트가 생략된 구간을 온마디 쉼표로 표시했어요. 원본과 비교하세요.'
      }));
  }
  function tempo(st, texts) {
    if (!st) return null;
    const sp = st.sp;
    const line = texts.filter(
      (t) => t.y > st.top && t.y < st.top + sp * 10 && t.x >= st.x0 - sp && t.x < st.x0 + sp * 20
    );
    for (const eq of line.filter((t) => t.str === '=')) {
      if (
        !line.some(
          (t) => t.str === 'q' && Math.abs(t.y - eq.y) < sp * 0.6 && eq.x - t.x > 0 && eq.x - t.x < 4 * sp
        )
      )
        continue;
      const n = line.find(
        (t) => /^\d{2,3}$/.test(t.str) && t.x > eq.x && t.x < eq.x + sp * 4 && Math.abs(t.y - eq.y) < sp * 0.4
      );
      if (n && +n.str >= 20 && +n.str <= 400) return +n.str;
    }
    return null;
  }
  // A two-digit fret and a run of touching frets can have identical PDF text.
  // Split only when the masking rectangles agree on the number of digits.
  function splitDigits(tab, texts, shapes) {
    const sp = tab.sp;
    return texts.flatMap((t) => {
      if (!/^\d{2,}$/.test(t.str) || t.y > tab.top || t.y < tab.bottom - sp || t.h > sp * 1.45) return [t];
      const rects = shapes
        .filter(
          (r) =>
            r.kind === 'F' &&
            r.n === 4 &&
            !r.curve &&
            Math.abs(r.y0 - t.y) < 0.1 * sp &&
            r.h > 0.5 * sp &&
            r.h < sp &&
            r.w > 0.5 * sp &&
            r.w < 2 * sp &&
            r.x0 > t.x - 0.22 * sp &&
            r.x1 < t.x + t.w + 0.35 * sp
        )
        .sort((a, b) => a.cx - b.cx);
      if (rects.length < 2) return [t];
      const sizes = rects.map((r) => (r.w / r.h > 1.55 ? 2 : 1));
      if (sizes.reduce((a, b) => a + b, 0) !== t.str.length) return [t];
      let offset = 0;
      return rects.map((r, i) => ({ ...t, x: r.x0, w: r.w, str: t.str.slice(offset, (offset += sizes[i])) }));
    });
  }
  function chords(st, tab, measures, texts) {
    if (!st) return;
    const sp = tab.sp;
    const labels = texts
      .filter(
        (t) =>
          t.y > st.top + sp * 0.65 &&
          t.y < st.top + 4 * sp &&
          t.h < sp * 3 &&
          /^(?:[A-G][#b]?m?\d*|[#b]|[Mm]\d*|maj\d*|dim\d*|aug\d*|sus[24]|add\d+|\/[A-G][#b]?|\d{1,2})$/.test(
            t.str
          )
      )
      .sort((a, b) => a.x - b.x);
    const beats = measures.flatMap((m) => m.beats).filter((b) => !b.grace);
    let label;
    for (const t of labels) {
      if (/^[A-G]/.test(t.str)) {
        label = { x: t.x, right: t.x + t.w, name: t.str };
        const nearest = beats
          .filter((b) => Math.abs(b.x - label.x) < sp * 3.2)
          .sort((a, b) => Math.abs(a.x - label.x - t.w / 2) - Math.abs(b.x - label.x - t.w / 2))[0];
        if (nearest && !nearest.printed) nearest.printed = label;
      } else if (label && Math.abs(t.x - label.right) < sp * 0.62) {
        label.name += t.str;
        label.right = t.x + t.w;
      }
    }
  }
  function ties(tab, measures, shapes) {
    const sp = tab.sp;
    const arcs = shapes.filter(
      (s) =>
        s.kind === 'F' &&
        s.curve &&
        s.w > sp &&
        s.h < sp * 2.5 &&
        s.cy > tab.bottom - sp * 2 &&
        s.cy < tab.top + 2 * sp
    );
    const events = measures.flatMap((m) =>
      m.beats
        .filter((b) => !b.grace)
        .concat(m.rests)
        .sort((a, b) => a.x - b.x)
    );
    events.forEach((b, i) => {
      const a = events[i - 1];
      if (!a?.notes || !b.notes) return;
      const matching = arcs.filter(
        (s) =>
          Math.abs(s.x0 - a.x) < 1.85 * sp &&
          Math.abs(s.x1 - b.x) < 1.85 * sp &&
          s.x0 >= a.x - sp * 0.32 &&
          s.x1 <= b.x + sp * 0.32
      );
      if (!matching.length) return;
      if (a.slash && b.slash && matching.some((s) => Math.abs(s.cy - tab.top + sp) < sp)) b.linked = true;
      const same = b.notes.filter((n) => a.notes.some((o) => o.s === n.s && o.f === n.f && !n.dead && !o.dead));
      if (
        same.length &&
        same.length === b.notes.length &&
        same.length === a.notes.length &&
        matching.length >= Math.min(2, same.length)
      ) {
        for (const n of same) n.tie = true;
      }
    });
  }
  function read(tab, measures, texts, shapes, g) {
    const { sp, top, bottom } = tab;
    const vs = shapes.filter(
      (v) =>
        v.kind === 'S' &&
        !v.curve &&
        v.w < sp * 0.22 &&
        v.h > sp * 0.58 &&
        v.h < sp * 6 &&
        v.y0 > bottom - 4 * sp &&
        v.y1 < top + 4 * sp
    );
    const music = texts.filter((t) => large(t, sp) && t.y < top + sp * 3 && t.y > bottom - sp * 3);
    for (const m of measures) {
      const warn = (reason) => {
        m.rhythmWarning ||= reason;
      };
      const within = (t) => t.x > m.x0 && t.x < m.x1;
      const glyphs = music.filter(within);
      const inside = glyphs.filter((t) => t.y < top + sp * 0.2 && t.y > bottom - sp * 0.35);
      const first = m.beats[0]?.x ?? m.x1;
      if (inside.some((t) => t.str === 'c' && t.x < first && Math.abs(t.y - top + 2 * sp) < sp * 0.4))
        m.tsMark = [4, 4];
      const stems = vs.filter((v) => v.cx > m.x0 + 0.28 * sp && v.cx < m.x1 - 0.28 * sp);
      for (const t of inside) {
        if (restValues.has(t.str)) {
          m.rests.push({ x: t.x + t.w * 0.5, dur: restValues.get(t.str), known: true });
          continue;
        }
        if (t.str === '\uf0c0') {
          const s = Math.round((top - t.y) / sp);
          const stem = stems.find((v) => v.cx > t.x - 0.25 * sp && v.cx < t.x + t.w + 0.25 * sp);
          const x = stem?.cx ?? t.x + t.w / 2;
          if (s >= 0 && s <= 5) {
            const beat = m.beats.find((b) => Math.abs(b.x - x) < 0.4 * sp);
            const note = { x, s, f: 0, dead: true, h: sp, xl: t.x, xr: t.x + t.w };
            if (beat) beat.notes.push(note);
            else m.beats.push({ x, notes: [note] });
          }
          continue;
        }
        if (!isStroke(t.str) && t.str !== '|') continue;
        // PDF.js can join several repeat slashes into one string. Use one stem per attack.
        const hollow = t.str === '|';
        const near = stems
          .filter(
            (v) =>
              v.cx >= t.x - 0.23 * sp &&
              v.cx < t.x + t.w - 0.12 * sp &&
              v.y1 < top - sp * 0.6 &&
              v.y1 > bottom + sp * 0.7 &&
              v.y0 < bottom - 0.12 * sp
          )
          .sort((a, b) => a.cx - b.cx);
        if (!hollow && near.length !== t.str.length) warn('빗금과 기둥 수가 달라요. 스트로크를 확인하세요.');
        for (const stem of hollow && !near.length ? [null] : near) {
          const x = stem?.cx ?? t.x + t.w / 2;
          if (!m.beats.some((b) => Math.abs(b.x - x) < sp * 0.4))
            m.beats.push({ x, notes: [], slash: true, stem, hollow });
        }
      }
      m.beats.sort((a, b) => a.x - b.x);
      for (const b of m.beats) {
        const candidates = stems.filter((v) => Math.abs(v.cx - b.x) < sp * 0.38);
        const stem = b.stem || candidates.sort((a, c) => Math.abs(a.cx - b.x) - Math.abs(c.cx - b.x))[0];
        b.stem = stem;
        const small = !b.slash && b.notes.every((n) => n.h < sp * 1.07 && !n.dead);
        const flag = glyphs.find((t) => /^[jJ]$/.test(t.str) && Math.abs(t.x - b.x) < 0.45 * sp);
        if (small && flag && flag.h < 3.75 * sp) b.grace = true;
        const dir = b.slash
          ? -1
          : stem && stem.y1 + stem.y0 < 2 * (top - (sp * b.notes.reduce((a, n) => a + n.s, 0)) / b.notes.length)
            ? -1
            : 1;
        const reading = stem && g.read(stem, dir, (shape) => shape.kind === 'F');
        const dot = glyphs.find(
          (t) =>
            (t.str === '.' || (t.str === '..' && b.notes.length > 1 && t.w < sp)) &&
            t.x + t.w / 2 - b.x > sp * 0.58 &&
            t.x - b.x < sp * 2.8 &&
            (b.slash
              ? Math.abs(t.y - top + 2 * sp) < sp
              : b.notes.some((n) => Math.abs(t.y - top + n.s * sp) < sp * 0.68))
        );
        b.stac = glyphs.some(
          (t) =>
            t.str === '.' &&
            Math.abs(t.x + t.w / 2 - b.x) < 0.85 * sp &&
            (t.y > top + 0.75 * sp || t.y < bottom - sp * 0.75 || (b.slash && t.y > top - 1.1 * sp))
        );
        if (dot) b.dot = true;
        if (b.hollow) b.dur = stem ? 2 : 1;
        else if (reading) {
          b.beamReading = reading;
          b.dur = 4 * 2 ** reading.count;
          if (reading.uncertain) warn('빔 수를 원본과 비교하세요.');
        } else if (flag) b.dur = 8;
        else if (stem) {
          b.dur = 4;
          b.bare = !b.slash && !b.grace;
        } else if (m.beats.length === 1 && !m.rests.length) b.dur = 1;
        else warn('기둥이 없는 음의 길이를 확인하세요.');
        if (b.dur) b.measured = true;
      }
      // Parenthesized cue above the main voice. Require separate rests on both
      // sides and opposing stems. The editor can play only one TAB part.
      const bracket = texts.find(
        (t) => within(t) && /^[()]$/.test(t.str) && t.h > 5 * sp && Math.abs(t.y - top) < 2 * sp
      );
      const cue =
        bracket &&
        glyphs.some((t) => restValues.has(t.str) && t.y > top + 0.5 * sp) &&
        glyphs.some((t) => restValues.has(t.str) && t.y <= bottom + 0.25 * sp);
      if (cue) {
        const extra = m.beats.filter(
          (b) =>
            b.stem?.y1 > top + sp &&
            b.notes.every((n) => n.s <= 1) &&
            (bracket.str === '(' ? b.x > bracket.x : b.x < bracket.x)
        );
        if (extra.length >= 2 && m.beats.some((b) => b.stem?.y0 < bottom)) {
          m.beats = m.beats.filter((b) => !extra.includes(b));
          m.cue = true;
        }
      }
      const regular = m.beats.filter((b) => !b.grace);
      const tuplets = texts.filter(
        (t) =>
          within(t) &&
          /^[36]$/.test(t.str) &&
          t.h > sp * 1.32 &&
          t.h < sp * 2.3 &&
          ((t.y < bottom && t.y > bottom - 4 * sp) || (t.y > top + sp && t.y < top + 4 * sp))
      );
      for (const t of tuplets) {
        const count = +t.str,
          center = t.x + t.w / 2;
        const groups = [];
        for (let k = 0; k + count <= regular.length; k++) {
          const group = regular.slice(k, k + count);
          const beam = group[0].beamReading?.beam;
          if (group.some((b) => b.trip || b.beamReading?.beam !== beam || b.dur !== group[0].dur)) continue;
          const dx = Math.abs((group[0].x + group.at(-1).x) / 2 - center);
          if (dx > sp * 1.3) continue;
          if (beam && Math.abs(beam.cy - t.y) < sp * 3.2) groups.push({ group, dx });
          if (!beam && group.every((b) => b.bare)) {
            const bracket = shapes.filter(
              (v) => v.kind === 'S' && v.n === 3 && !v.curve && v.h < sp && Math.abs(v.cy - t.y) < sp
            );
            if (
              bracket.some((v) => Math.abs(v.x0 - group[0].x) < sp && Math.abs(v.x1 - center) < sp * 1.5) &&
              bracket.some((v) => Math.abs(v.x1 - group.at(-1).x) < sp && Math.abs(v.x0 - center) < sp * 1.5)
            )
              groups.push({ group, dx });
          }
        }
        const best = groups.sort((a, b) => a.dx - b.dx)[0];
        if (best)
          for (const b of best.group) {
            b.trip = true;
            if (count === 6) b.sext = true;
          }
      }
      m.rhythmSource = 'embedded-tab';
      if (!regular.length && !m.rests.length) warn('타브에서 음과 쉼표를 찾지 못했어요.');
    }
    ties(tab, measures, shapes);
  }
  function probability(features) {
    let x = features;
    for (const [i, [weights, bias]] of StemWeights.entries()) {
      x = weights.map((row, k) => row.reduce((s, w, j) => s + w * x[j], bias[k]));
      if (i === 0) x = x.map((v) => Math.max(0, v));
    }
    return 1 / (1 + Math.exp(-x[0]));
  }
  // A bare stem in numeric TAB has no open/filled head. Never overwrite a beam, flag,
  // rest or hollow slash. Test the model's proposal, do not search for a forced fit.
  function resolve(m, cap, meter, ticks, restTicks) {
    if (
      typeof StemWeights === 'undefined' ||
      cap !== 1920 ||
      meter?.[0] !== 4 ||
      meter[1] !== 4 ||
      m.rhythmWarning
    )
      return;
    const a = m.beats
      .filter((b) => !b.grace)
      .concat(m.rests)
      .sort((a, b) => a.x - b.x);
    const candidates = a.filter((b) => b.bare);
    if (!candidates.length || a.length < 2 || a.some((b) => !b.dur || b.trip || b.quint)) return;
    const base = a.map((b) => (b.notes ? ticks(b) : restTicks(b)));
    const total = base.reduce((s, t) => s + t, 0);
    if (total >= cap) return;
    const width = a.map((b, i) => (a[i + 1]?.x ?? m.x1) - b.x);
    if (width.some((v) => v <= 0)) return;
    const bareTotal = candidates.reduce((s, b) => s + ticks(b), 0);
    const guesses = candidates.filter((b) => {
      const i = a.indexOf(b);
      return (
        probability([
          width[i] / (m.x1 - a[0].x),
          width[i] / Math.max(...width),
          +(i === a.length - 1),
          +(i === 0),
          a.length / 8,
          base[i] / 480,
          total / cap,
          candidates.length / 4,
          bareTotal / cap
        ]) >= 0.8
      );
    });
    if (total + guesses.reduce((s, b) => s + ticks(b), 0) !== cap) return;
    for (const b of guesses) {
      b.dur = 2;
      b.guessDur = true;
      b.measured = false;
    }
    m.rhythmWarning = '기둥 모양이 같은 음 중 2분음표를 학습 모델로 추정했어요. 원본과 비교하세요.';
  }
  return { signature, systems, tacet, tempo, read, resolve, splitDigits, chords };
})();
