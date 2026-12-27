// Music fonts in a subset PDF can reassign every character, even to whitespace.
// Classify the ink, then require an appropriate anchor in the score.
const RhythmSymbols = (() => {
  function outline(commands) {
    const paths = [];
    if (!Array.isArray(commands) || commands.length > 600) return [];
    for (const { cmd, args: a } of commands) {
      if (cmd === 'moveTo') paths.push([a]);
      else if (paths.length && cmd === 'lineTo') paths.at(-1).push(a);
      else if (paths.length && (cmd === 'bezierCurveTo' || cmd === 'quadraticCurveTo')) {
        const path = paths.at(-1),
          p = path.at(-1);
        for (let i = 1; i <= 8; i++) {
          const t = i / 8,
            s = 1 - t;
          path.push(
            [0, 1].map((k) =>
              a.length === 4
                ? s * s * p[k] + 2 * t * s * a[k] + t * t * a[2 + k]
                : s ** 3 * p[k] + 3 * s * s * t * a[k] + 3 * t * t * s * a[2 + k] + t ** 3 * a[4 + k]
            )
          );
        }
      }
    }
    return paths;
  }

  function sample(paths) {
    if (!paths.length) return null;
    const pts = paths.flat();
    if (pts.length > 5000 || pts.length < 3) return null;
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs),
      y0 = Math.min(...ys);
    const w = Math.max(...xs) - x0,
      h = Math.max(...ys) - y0;
    if (!(w > 0 && h > 0)) return null;
    const aspect = Math.log(w / h);
    const pixels = new Array(120).fill(0);
    for (let j = 0; j < 36; j++) {
      const y = y0 + ((j + 0.5) * h) / 36,
        cuts = [];
      for (const path of paths)
        for (let k = 0; k < path.length; k++) {
          const a = path[k],
            b = path[(k + 1) % path.length];
          if (a[1] > y !== b[1] > y) cuts.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
      cuts.sort((a, b) => a - b);
      let q = 0;
      for (let i = 0; i < 30; i++) {
        while (cuts[q] < x0 + ((i + 0.5) * w) / 30) q++;
        pixels[Math.floor(j / 3) * 10 + Math.floor(i / 3)] += q % 2;
      }
    }
    return { aspect, pixels };
  }

  function classify(paths) {
    if (typeof SymbolPrototypes === 'undefined') return null;
    const grid = sample(paths);
    if (!grid) return null;
    const { aspect, pixels } = grid;
    let best = 0.047,
      label = null;
    for (const [name, ratio, template] of SymbolPrototypes) {
      let err = 0.35 * (aspect - ratio) ** 2;
      for (let i = 0; i < pixels.length && err < best; i++)
        err += (pixels[i] - template[i]) ** 2 / (81 * 120);
      if (err < best) {
        best = err;
        label = name;
      }
    }
    return label;
  }

  // Read individual glyphs from the PDF operator list; the text layer merges
  // adjacent symbols. The path data is numeric and never evaluated as code.
  function collector(page, O) {
    const symbols = [],
      cache = new Map();
    let font,
      size,
      x = 0,
      y = 0,
      offset = 0,
      active = false,
      scale = 1;
    function op(fn, a, ctm) {
      if (fn === O.beginText) {
        x = y = offset = 0;
        scale = 1;
      } else if (fn === O.setFont) {
        [font, size] = a;
        active =
          page.commonObjs?.has?.(font) &&
          /Emmentaler|Bravura|Leland|Petaluma|Gonville|Feta/i.test(page.commonObjs.get(font)?.name || '');
      } else if (fn === O.setTextMatrix) {
        x = a[4];
        y = a[5];
        offset = 0;
        scale = a[0];
      } else if (fn === O.moveText || fn === O.setLeadingMoveText) {
        x += a[0] * scale;
        y += a[1] * scale;
        offset = 0;
      } else if (fn === O.showText) {
        for (const g of a[0]) {
          if (typeof g === 'number') {
            offset -= g * size * 0.001 * scale;
            continue;
          }
          if (!g) continue;
          const w = g.width * size * 0.001 * scale;
          if (active && g.fontChar) {
            const id = font + '_path_' + g.fontChar;
            if (!cache.has(id))
              cache.set(id, page.commonObjs.has(id) ? classify(outline(page.commonObjs.get(id))) : null);
            const label = cache.get(id);
            if (label)
              symbols.push({
                label,
                x: ctm[0] * (x + offset) + ctm[2] * y + ctm[4],
                y: ctm[1] * (x + offset) + ctm[3] * y + ctm[5],
                w: w * ctm[0],
                h: Math.abs(ctm[3] * size * scale)
              });
          }
          offset += w;
        }
      }
    }
    return { op, symbols };
  }

  function fromPaths(tab, shapes) {
    const sp = tab.sp,
      ink = [];
    const byPaint = new Map();
    for (const s of shapes)
      if (s.curve && s.paint !== undefined) {
        if (!byPaint.has(s.paint)) byPaint.set(s.paint, []);
        byPaint.get(s.paint).push(s);
      }
    for (const s of shapes) {
      if (
        s.cx < tab.x0 ||
        s.cx > tab.x1 ||
        s.cy < tab.bottom - 4 * sp ||
        s.cy > tab.top + 4 * sp ||
        s.kind !== 'F' ||
        s.w < sp * 0.14 ||
        s.w > sp * 2.2 ||
        s.h < sp * 0.14 ||
        s.h > sp * 5 ||
        (!s.curve && (s.n !== 4 || s.h > sp * 0.7 || Math.abs(s.cy - (tab.top + tab.bottom) / 2) > sp))
      )
        continue;
      if (s.labelInk === undefined) {
        const parts = [s.poly || s.pts];
        if (s.curve && s.h > sp * 1.3)
          for (const child of byPaint.get(s.paint) || []) {
            if (
              child !== s &&
              child.paint === s.paint &&
              s.paint !== undefined &&
              child.curve &&
              child.x0 >= s.x0 - 0.01 &&
              child.x1 <= s.x1 + 0.01 &&
              child.y0 >= s.y0 - 0.01 &&
              child.y1 <= s.y1 + 0.01
            )
              parts.push(child.poly || child.pts);
          }
        s.labelInk = classify(parts);
      }
      const label = s.labelInk;
      if (!label || !/^(flag|rest|dot)/.test(label)) continue;
      if (label === 'dot' && s.h > sp * 0.65) continue;
      ink.push({ label, x: s.x0, y: s.cy, w: s.w, h: s.h, y0: s.y0, y1: s.y1, path: true });
    }
    return ink;
  }
  function signature(st, ink, before) {
    const sp = st.sp,
      mid = (st.top + st.bottom) / 2;
    const left = ink.filter((t) => t.x >= st.x0 && t.x < before && Math.abs(t.y - mid) < 2.6 * sp);
    if (left.some((t) => t.label === 'common' && Math.abs(t.y - mid) < 0.4 * sp)) return [4, 4];
    for (const a of left.filter((t) => /^ts[1-9]$/.test(t.label))) {
      const b = left.find(
        (t) =>
          /^ts[248]$/.test(t.label) &&
          Math.abs(t.x + t.w / 2 - a.x - a.w / 2) < sp * 0.25 &&
          a.y - t.y > sp * 0.9 &&
          a.y - t.y < sp * 2.5
      );
      if (b) return [+a.label.slice(2), +b.label.slice(2)];
    }
    return null;
  }

  function flag(ink, v, dir, sp) {
    const tip = dir > 0 ? v.y1 : v.y0;
    return ink.find(
      (t) =>
        t.label.startsWith('flag') &&
        Math.abs(t.x - v.cx) < 0.3 * sp &&
        Math.abs((t.path ? (dir > 0 ? t.y1 : t.y0) : t.y) - tip) < 0.37 * sp
    );
  }

  function finish(st, measures, ink, staff = false) {
    const { sp, top, bottom } = st;
    const mid = (top + bottom) / 2;
    const rests = ink.filter((t) => t.label.startsWith('rest') && Math.abs(t.y - mid) < 1.6 * sp);
    const dots = ink.filter(
      (t) => t.label === 'dot' && t.y >= bottom - (staff ? 5 : 1) * sp && t.y <= top + (staff ? 5 : 1) * sp
    );
    for (const m of measures) {
      for (const t of rests) {
        const x = t.x + t.w / 2;
        if (x < m.x0 || x >= m.x1) continue;
        if (m.beats.some((b) => Math.abs(b.x - x) < 0.55 * sp)) {
          m.rhythmWarning = '음과 겹친 쉼표가 있어요. 성부를 확인하세요.';
          continue;
        }
        m.rests.push({ x, y: t.y, dur: +t.label.slice(4), known: true, method: 'outline' });
      }
      const items = m.beats.concat(m.rests).sort((a, b) => a.x - b.x);
      for (const [i, b] of items.entries()) {
        const end = Math.min(b.x + sp * 2.7, (items[i + 1]?.x ?? m.x1) - sp * 0.17);
        const ys = b.headYs || (b.notes ? b.notes.map((n) => top - n.s * sp) : [b.y]);
        // Chords can have a copy of one augmentation dot on several strings.
        const dx = dots
          .filter(
            (t) =>
              t.x + t.w / 2 > b.x + 0.28 * sp &&
              t.x + t.w / 2 < end &&
              ys.some((y) => Math.abs(t.y - y) < sp * (b.notes?.length > 1 ? 1.6 : 1.1))
          )
          .map((t) => t.x)
          .sort((a, b) => a - b);
        if (dx.length) b.dot = dx.at(-1) - dx[0] > sp * 0.4 ? 2 : true;
      }
    }
    const first = measures[0];
    const mark = signature(st, ink, Math.min(first.beats[0]?.x ?? first.x1, ...first.rests.map((t) => t.x)));
    if (mark) first.tsMark = mark;
  }

  // Transfer the staff rhythm only if every TAB column and every pitched
  // notehead correspond in both directions. Leave polyphony to the voice reader.
  function aligned(st, measures, ink, g) {
    const sp = st.sp;
    const zone = ink.filter(
      (t) => t.y > st.bottom - sp * 5.5 && t.y < st.top + sp * 5.5 && t.x >= st.x0 && t.x < st.x1
    );
    const heads = zone.filter((t) => t.label.startsWith('head')).sort((a, b) => a.x - b.x);
    const beats = measures.flatMap((m) => m.beats);
    if (
      !beats.length ||
      beats.length !== heads.length ||
      beats.some(
        (b, i) => b.grace || b.notes.length !== 1 || Math.abs(heads[i].x + heads[i].w / 2 - b.x) > 0.48 * sp
      )
    )
      return false;
    const readings = [];
    for (const h of heads) {
      const dur = +h.label.slice(4);
      const stems = [];
      for (const v of g.vertical) {
        if (v.h < 1.65 * sp) continue;
        const dir = v.cx > h.x + h.w / 2 ? 1 : -1;
        const dx = Math.abs(v.cx - h.x - (dir > 0 ? h.w : 0)),
          dy = Math.abs(h.y - (dir > 0 ? v.y0 : v.y1));
        if (dx < 0.28 * sp && dy < 0.85 * sp) stems.push({ v, dir, cost: dx + dy });
      }
      if (!stems.length && dur !== 1) return false;
      const s = stems.sort((a, b) => a.cost - b.cost)[0];
      const beam = s && g.read(s.v, s.dir);
      const f = s && !beam && flag(zone, s.v, s.dir, sp);
      readings.push({
        dur: beam ? 4 * 2 ** beam.count : f ? +f.label.slice(4) : dur,
        headYs: [h.y],
        measured: true,
        ev: 'aligned-head',
        beamReading: beam
      });
    }
    beats.forEach((b, i) => Object.assign(b, readings[i]));
    for (const m of measures) m.rhythmSource = 'aligned-ink';
    finish(st, measures, zone, true);
    return true;
  }

  return { collector, sample, classify, fromPaths, flag, finish, aligned };
})();
