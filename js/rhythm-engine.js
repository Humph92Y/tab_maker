// Geometric anchors and an offline neural classifier, shared by PDF and image readers.
// PDF coordinates increase upwards. Profile coordinates point from the beam to the head.
const RhythmEngine = (() => {
  function predict(profile) {
    if (typeof BeamModel === 'undefined') return null;
    let v = profile;
    for (let layer = 0; layer < BeamModel.length; layer++) {
      const { w, b } = BeamModel[layer],
        out = b.slice();
      v.forEach((a, i) => {
        if (a) for (let j = 0; j < out.length; j++) out[j] += a * w[i][j];
      });
      v = layer === BeamModel.length - 1 ? out : out.map((a) => Math.max(0, a));
    }
    const best = Math.max(...v);
    return { count: v.indexOf(best), confidence: 1 / v.reduce((s, x) => s + Math.exp(x - best), 0) };
  }
  function profile(sample) {
    return Array.from({ length: 32 }, (_, k) => Math.max(0, Math.min(1, sample(k * 0.095 - 0.38))));
  }
  function decide(ink, levels) {
    const ml = predict(ink);
    // Never replace a clean geometric reading just to fill the measure.
    const agree = ml && ml.count === levels && ml.confidence >= 0.8;
    return { count: Math.min(3, levels), uncertain: levels > 3 || !agree, ml, ink };
  }
  function unique(items, eps) {
    return items.sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > eps);
  }

  // A stem is identified by its head-side endpoint, not by a global baseline.
  function geometry(st, shapes, beamThick, beamYAt, maxStem = 9) {
    const sp = st.sp;
    const inZone = (s) =>
      !s.curve && s.y0 > st.bottom - 8 * sp && s.y1 < st.top + 8 * sp && s.x1 > st.x0 && s.x0 < st.x1;
    const local = shapes.filter(inZone);
    const vertical = local.filter((s) => s.w < sp * 0.21 && s.h >= sp * 1.1 && s.h <= sp * maxStem);
    const beams = [];
    for (const b of local) {
      if (b.w < sp * 0.55 || b.h > b.w * 0.86 + sp * 0.6) continue;
      const line = b.kind === 'S' && b.n === 2;
      if (!line && !(b.kind === 'F' && (b.n === 4 || b.n === 5))) continue;
      const thickness = (line ? b.lw : beamThick(b)) / sp;
      if (!(thickness >= 0.15 && thickness <= 0.72)) continue;
      beams.push({ b, thickness });
    }
    function read(stem, dir, owns) {
      const x = stem.cx,
        tip = dir > 0 ? stem.y1 : stem.y0;
      const stripes = [];
      for (const { b, thickness } of beams) {
        if (x < b.x0 - sp * 0.14 || x > b.x1 + sp * 0.14) continue;
        if (owns && !owns(b)) continue;
        const y = beamYAt(b, Math.max(b.x0 + 0.001, Math.min(b.x1 - 0.001, x)));
        const d = (dir * (tip - y)) / sp;
        if (d < -0.38 || d > 2.45 || d > stem.h / sp - 0.32) continue;
        stripes.push({ b, d, thickness });
      }
      const hits = stripes.sort((a, b) => a.d - b.d);
      if (!hits.length || hits[0].d > 0.4) return null;
      const first = hits[0],
        connected = [first];
      for (const s of hits.slice(1)) {
        if (s.d - connected.at(-1).d > 0.99) break;
        connected.push(s);
      }
      const levels = unique(
        connected.map((s) => s.d),
        0.15
      ).length;
      const ink = profile((z) =>
        Math.max(...connected.map((s) => 0.5 + (s.thickness / 2 - Math.abs(z + first.d - s.d)) / 0.09))
      );
      return { ...decide(ink, levels), beam: first.b };
    }
    return { vertical, read };
  }

  function setReading(b, read, code) {
    b.dur = 4 * 2 ** read.count;
    b.measured = true;
    b.ev = code + '-' + read.count;
    b.beamReading = read;
    if (read.uncertain) b.guessDur = true;
  }

  function direct(tab, measures, g, ink) {
    const sp = tab.sp,
      found = [];
    const beats = measures.flatMap((m) => m.beats).filter((b) => !b.grace);
    for (const b of beats) {
      if (!b.notes.length) continue;
      const ys = b.notes.map((n) => tab.top - n.s * sp);
      const hi = Math.max(...ys),
        lo = Math.min(...ys);
      const candidates = [];
      for (const v of g.vertical) {
        const dx = Math.abs(v.cx - b.x) / sp;
        if (dx > 0.24) continue;
        for (const dir of [-1, 1]) {
          const gap = dir === 1 ? (v.y0 - hi) / sp : (lo - v.y1) / sp;
          if (gap < 0.08 || gap > 0.97) continue;
          const tip = dir === 1 ? v.y1 : v.y0;
          if (tip < tab.bottom - 5 * sp || tip > tab.top + 5 * sp) continue;
          const read = g.read(v, dir);
          candidates.push({ b, v, dir, read, score: dx + Math.abs(gap - 0.53) * 0.25 + (read ? 0 : 1) });
        }
      }
      if (!candidates.length) continue;
      const a = candidates.sort((a, b) => a.score - b.score)[0];
      // Open stems are drawn as two symmetric strokes. Coincident fill/stroke
      // paths and stems belonging to separate voices are not an open stem.
      a.half = !a.read && candidates.some(({ dir, v, read }) => {
        const gap = Math.abs(a.v.cx - v.cx) / sp;
        return dir === a.dir && !read && gap > 0.2 && gap < 0.49 &&
          Math.abs((a.v.cx + v.cx) / 2 - b.x) < sp * 0.08 &&
          Math.abs(a.v.y0 - v.y0) < sp * 0.1 && Math.abs(a.v.y1 - v.y1) < sp * 0.1;
      });
      found.push(a);
    }
    // A separate horizontal rhythm row is owned by readTabRhythm. Its
    // rests and dots may be below the strings, outside the inline zone.
    const below = found.filter((a) => a.dir < 0 && a.v.y0 < tab.bottom - sp * 0.4);
    const detached =
      below.length >= 3 &&
      below.length >= found.length * 0.8 &&
      below.some(
        (a) => below.filter((b) => Math.abs(a.v.y0 - b.v.y0) < sp * 0.35).length >= below.length * 0.75
      );
    if (ink && !detached && found.length && found.length >= beats.length * 0.8) {
      const flags = found.map((a) => RhythmSymbols.flag(ink, a.v, a.dir, sp));
      const localInk = ink.filter(
        (t) => t.x > tab.x0 && t.x < tab.x1 && t.y > tab.bottom - sp && t.y < tab.top + sp
      );
      // A whole line of unflagged quarters may have no other music glyphs.
      // Require a tight anchor on every fret, with both stem directions, to
      // distinguish this from an independent row of stems below the TAB.
      const isolated = new Set(measures.filter((m) => m.beats.length === 1).map((m) => m.beats[0]));
      const anchored = new Set(found.map((a) => a.b));
      const mixed = !flags.some(Boolean) && found.length >= 3 &&
        beats.every((b) => anchored.has(b) || isolated.has(b)) &&
        found.some((a) => a.dir === 1) && found.some((a) => a.dir === -1) &&
        found.every((a) => !a.read && a.score < 1.12 && a.v.h > sp * 1.5);
      const evidence = mixed || found.some((a) => a.half) || flags.some(Boolean) ||
        localInk.some((t) => /^(dot|rest|common|ts)/.test(t.label));
      if (evidence) {
        for (const [i, a] of found.entries()) {
          const f = flags[i];
          if (a.read) setReading(a.b, a.read, 'tab');
          else {
            a.b.dur = f ? +f.label.slice(4) : a.half ? 2 : 4;
            // Keep short endings intact on lines of identical quarter stems.
            a.b.bare = !f && !a.half && !mixed;
            a.b.measured = true;
            a.b.ev = f ? 'flag' : a.half ? 'open-stem' : 'stem';
          }
        }
        if (mixed) for (const b of isolated) {
          if (!anchored.has(b)) Object.assign(b, { dur: 1, measured: true, guessDur: true, ev: 'no-stem' });
        }
        RhythmSymbols.finish(tab, measures, localInk);
        for (const m of measures) {
          m.rhythmSource = 'direct-ink';
          if (m.beats.some((b) => !b.measured || b.guessDur))
            m.rhythmWarning = '기둥 또는 빔의 길이를 확인하세요.';
        }
        return true;
      }
    }
    const beamed = found.filter((a) => a.read);
    // Require a shared beam and a consistent system of stems anchored to numerals.
    // The conventional detached, all-down rhythm row has its own legacy reader.
    if (
      found.length < beats.length * 0.75 ||
      beamed.length < 2 ||
      !beamed.some((a) =>
        beamed.some(
          (c) =>
            c !== a &&
            a.dir === c.dir &&
            a.read.beam === c.read.beam &&
            (a.dir === 1 || a.v.y0 > tab.bottom || Math.abs(a.v.y0 - c.v.y0) > sp * 0.3)
        )
      )
    )
      return false;
    for (const a of found) {
      if (a.read) setReading(a.b, a.read, 'tab');
      else {
        a.b.dur = a.half ? 2 : 4;
        a.b.measured = true;
        if (!a.half) a.b.guessDur = true;
      }
    }
    for (const m of measures) {
      m.rhythmSource = 'tab-local';
      if (m.beats.some((b) => b.guessDur || (!b.grace && !b.measured)))
        m.rhythmWarning = '기둥이나 빔이 불분명한 타격이 있어요.';
    }
    return true;
  }

  // Emmentaler is a music font whose text extraction is not SMuFL.
  // Require both the embedded font identity and correct geometric alignment.
  function meter(st, texts, before) {
    const sp = st.sp,
      mid = (st.top + st.bottom) / 2;
    const glyphs = texts.filter(
      (t) => t.musicFont && t.x >= st.x0 && t.x + t.w < before && Math.abs(t.y - mid) < 2.3 * sp
    );
    const digits = glyphs.filter((t) => /^\d{1,2}$/.test(t.str) && t.h > sp * 2);
    for (const u of digits.filter((t) => t.y > mid - sp * 0.15)) {
      const l = digits.find(
        (t) => Math.abs(u.y - t.y - 2 * sp) < sp * 0.32 && Math.abs(t.x + t.w / 2 - u.x - u.w / 2) < sp * 0.4
      );
      if (l && [2, 4, 8, 16, 32].includes(+l.str) && +u.str > 0 && +u.str <= 32) return [+u.str, +l.str];
    }
    if (glyphs.some((t) => t.str === 'º' && Math.abs(t.y - mid) < sp * 0.35)) return [4, 4];
    return null;
  }

  // Merge only when the printed rests and both stem directions give identical
  // clocks at every shared onset and both end at the declared bar line.
  // No inferred padding. A conflict leaves the measure flagged for review.
  function mergeVoices(m, st, glyphs, byBeat, mark) {
    if (!mark || !m.beats.length || m.beats.some((b) => !byBeat.has(b))) return false;
    const sp = st.sp,
      mid = (st.top + st.bottom) / 2;
    const items = [],
      times = new Map(),
      sustains = new Map();
    let paired = 0;
    for (const b of m.beats) {
      const sounds = byBeat.get(b).sounds;
      if (sounds.length !== b.notes.length || sounds.some((q) => !q.dir)) return false;
      const ordered = b.notes.slice().sort((a, b) => a.s - b.s);
      const voices = new Map();
      for (const [i, q] of sounds
        .slice()
        .sort((a, b) => b.y - a.y)
        .entries()) {
        const d = 1920 / q.dur;
        if (voices.has(q.dir) && voices.get(q.dir) !== d) return false;
        voices.set(q.dir, d);
        sustains.set(ordered[i], d);
      }
      if (voices.size === 2) paired++;
      items.push({ x: b.x, b, voices });
    }
    if (paired < 2) return false;
    const restCodes = { 157: 4, 162: 8, 165: 16 };
    for (const g of glyphs) {
      const denom = restCodes[g.str.charCodeAt(0)];
      if (!denom || g.x < m.x0 || g.x >= m.x1 || Math.abs(g.y - mid) < sp * 0.7) continue;
      const dot = glyphs.some(
        (t) =>
          t.str === 'P' &&
          t.w < sp * 0.6 &&
          t.x > g.x &&
          t.x < g.x + sp * 1.9 &&
          Math.abs(t.y - g.y) < sp * 0.75
      );
      items.push({
        x: g.x + g.w / 2,
        voices: new Map([[g.y > mid ? 1 : -1, (1920 / denom) * (dot ? 1.5 : 1)]])
      });
    }
    const cursor = new Map([
      [1, 0],
      [-1, 0]
    ]);
    let prev = -1,
      first = null;
    for (const { b, voices, x } of items.sort((a, b) => a.x - b.x)) {
      const start = [...voices.keys()].map((dir) => cursor.get(dir));
      if (!start.every((t) => t === start[0])) return false;
      if (b) {
        if (start[0] <= prev) return false;
        prev = start[0];
        times.set(b, prev);
      } else if (first === null) first = x;
      for (const [dir, d] of voices) cursor.set(dir, cursor.get(dir) + d);
    }
    const capacity = (mark[0] * 1920) / mark[1];
    if (cursor.get(1) !== capacity || cursor.get(-1) !== capacity) return false;
    const gaps = m.beats.map((b, i) => (times.get(m.beats[i + 1]) ?? capacity) - times.get(b));
    const lead = times.get(m.beats[0]);
    const supported = (d) => [1, 2, 4, 8, 16, 32].includes(1920 / d);
    if (!gaps.every(supported) || (lead && (!supported(lead) || first === null))) return false;
    if (lead) m.rests.push({ x: first, dur: 1920 / lead, known: true, method: 'shared-rest' });
    m.beats.forEach((b, i) => {
      b.dur = 1920 / gaps[i];
      b.measured = true;
      b.ev = 'voices';
      for (const n of b.notes) if (sustains.get(n) !== gaps[i]) n.holdTicks = sustains.get(n);
    });
    m.rhythmSource = 'voices';
    m.rhythmWarning = '두 성부의 시작점을 합쳤어요. 성부별 쉼표와 음의 지속 시간을 원본과 비교하세요.';
    return true;
  }

  function paired(st, measures, texts, g) {
    const sp = st.sp;
    const glyphs = texts.filter(
      (t) =>
        t.musicFont &&
        t.h > sp * 3 &&
        t.h < sp * 5 &&
        t.y > st.bottom - 5.5 * sp &&
        t.y < st.top + 5.5 * sp &&
        t.x > st.x0 &&
        t.x < st.x1
    );
    const heads = glyphs
      .filter((t) => /^[jP90]$/.test(t.str) && t.w >= sp * 1.06 && t.w < sp * 2.12)
      .map((t) => ({ ...t, cx: t.x + t.w / 2 }));
    const beats = measures.flatMap((m) => m.beats).filter((b) => !b.grace && b.notes.length);
    if (!beats.length || !heads.length) return false;
    const matched = beats.map((b) => ({ b, heads: heads.filter((h) => Math.abs(h.cx - b.x) < sp * 0.64) }));
    // A voice above TAB has a different onset sequence. Test both directions.
    if (
      matched.some((c) => !c.heads.length) ||
      heads.some((h) => !beats.some((b) => Math.abs(h.cx - b.x) < sp * 0.64))
    )
      return false;
    const mark = meter(st, texts, beats[0].x - sp * 0.4);
    if (mark) measures[0].tsMark = mark;
    const byBeat = new Map();
    for (const item of matched) {
      const sounds = [];
      for (const h of item.heads) {
        if (h.str === '0' && h.w > sp * 1.63) {
          sounds.push({ dur: 1 });
          continue;
        }
        const stems = g.vertical
          .filter(
            (v) =>
              v.h > sp * 1.7 &&
              Math.min(Math.abs(v.cx - h.x), Math.abs(v.cx - h.x - 1.25 * sp), Math.abs(v.cx - h.x - h.w)) <
                sp * 0.19 &&
              h.y > v.y0 - sp * 0.85 &&
              h.y < v.y1 + sp * 0.85
          )
          .sort(
            (a, b) =>
              Math.abs(h.y - (a.cx > h.cx ? a.y0 : a.y1)) - Math.abs(h.y - (b.cx > h.cx ? b.y0 : b.y1))
          );
        if (!stems.length) continue;
        const v = stems[0],
          dir = v.cx > h.cx ? 1 : -1;
        const r = g.read(v, dir);
        const flagged =
          !r &&
          texts.some(
            (t) =>
              t.musicFont &&
              t.str === 'T' &&
              Math.abs(t.x - v.cx) < sp * 0.22 &&
              Math.abs(t.y - (dir === 1 ? v.y1 : v.y0)) < sp * 0.28
          );
        const hollow = h.str === 'P' || (h.str === '9' && !item.heads.some((z) => z.str === 'j'));
        sounds.push({
          dur: r ? 4 * 2 ** r.count : flagged ? 8 : hollow ? 2 : 4,
          read: r,
          dir,
          y: h.y,
          diamond: h.str === '9' && !r && !flagged
        });
      }
      if (!sounds.length) continue;
      const base = sounds.find((q) => q.read) || sounds[0];
      byBeat.set(item.b, { ...base, sounds, mixed: sounds.some((q) => q.dur !== base.dur) });
    }
    if (byBeat.size < beats.length * 0.85) return false;
    for (const m of measures) {
      if (mergeVoices(m, st, glyphs, byBeat, mark)) continue;
      m.rhythmSource = 'paired';
      // A diamond-only harmonic has the same head for a half and a quarter.
      // Do not lock its duration as measured. Leave unresolved values to the
      // existing, explicitly flagged spacing estimate.
      const onlyDiamonds =
        m.beats.length && m.beats.every((b) => byBeat.get(b)?.sounds.every((q) => q.diamond));
      if (onlyDiamonds) {
        m.rhythmWarning = '마름모 모양만으로 음 길이를 구분할 수 없어요.';
        if (!mark || m.beats.length * 960 !== (mark[0] * 1920) / mark[1]) continue;
      }
      for (const b of m.beats) {
        const got = byBeat.get(b);
        if (!got) continue;
        if (got.sounds.every((q) => q.diamond)) {
          m.rhythmWarning = '마름모 모양의 음 길이를 원본과 대조하세요.';
          b.dur = got.dur;
          b.guessDur = true;
          continue;
        }
        if (got.read) setReading(b, got.read, 'staff');
        else {
          b.dur = got.dur;
          b.measured = true;
          b.ev = 'music-head';
        }
        if (got.mixed) m.rhythmWarning = '성부마다 음 길이가 달라요. 쉼표와 시작점을 확인하세요.';
        if (b.guessDur) m.rhythmWarning = '빔 개수가 불확실해요.';
      }
    }
    return true;
  }

  function recognize(tab, st, measures, texts, shapes, beamThick, beamYAt) {
    if (!measures.length) return false;
    // Honor standard music tokens before interpreting unencoded outlines.
    const standard = texts.some(
      (t) =>
        t.y > tab.bottom - 5 * tab.sp &&
        t.y < tab.top + tab.sp &&
        /[\uE080-\uE08B\uE1E7\uE240-\uE247\uE4E3-\uE4E8]/u.test(t.str)
    );
    const ink =
      !standard &&
      typeof RhythmSymbols !== 'undefined' &&
      texts.symbols &&
      texts.symbols.concat(RhythmSymbols.fromPaths(tab, shapes));
    if (direct(tab, measures, geometry(tab, shapes, beamThick, beamYAt), ink)) {
      const ts = meter(tab, texts, measures[0].beats[0]?.x || tab.x0);
      if (ts && !measures[0].tsMark) measures[0].tsMark = ts;
      return true;
    }
    if (st && ink && RhythmSymbols.aligned(st, measures, ink, geometry(st, shapes, beamThick, beamYAt, 16)))
      return true;
    return (
      !!st &&
      texts.some((t) => t.musicFont) &&
      paired(st, measures, texts, geometry(st, shapes, beamThick, beamYAt))
    );
  }
  return { recognize, profile, predict, decide, geometry, mergeVoices };
})();
