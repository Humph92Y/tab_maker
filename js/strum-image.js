// Six-line raster rhythm TAB. Coordinates are in pixels, y increases downwards.
const StrumImage = (() => {
  function digit(pixels) {
    const [w, h, b, c] = TabDigits;
    const hidden = b.slice(),
      logits = c.slice();
    const peak = Math.max(0.01, ...pixels);
    pixels.forEach((p, i) => {
      for (let j = 0; j < b.length; j++) hidden[j] += (p / peak) * w[i][j];
    });
    hidden.forEach((v, j) => {
      if (v > 0) for (let k = 0; k < c.length; k++) logits[k] += v * h[j][k];
    });
    const top = Math.max(...logits);
    return { f: logits.indexOf(top), prob: 1 / logits.reduce((s, x) => s + Math.exp(x - top), 0) };
  }

  function runs(start, end, predicate) {
    const out = [];
    for (let x = Math.max(0, Math.ceil(start)); x <= end; x++) {
      if (!predicate(x)) continue;
      const a = x;
      while (x + 1 <= end && predicate(x + 1)) x++;
      out.push({ a, b: x, c: (a + x) / 2, w: x - a + 1 });
    }
    return out;
  }

  function systems(at, w, h) {
    const ink = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      let n = 0,
        sum = 0;
      for (let x = 0; x < w; x++) {
        const p = at(x, y);
        if (p > 0.09) n++;
        sum += p;
      }
      if (n > w * 0.39) ink[y] = sum;
    }
    const rows = runs(0, h - 1, (y) => ink[y] > 0).map(({ a, b }) => {
      let n = 0,
        sum = 0;
      for (let i = a; i <= b; i++) {
        n += ink[i];
        sum += ink[i] * i;
      }
      return sum / n;
    });
    const out = [];
    for (let i = 0; i <= rows.length - 6; i++) {
      const lines = rows.slice(i, i + 6),
        top = lines[0],
        bottom = lines[5],
        sp = (bottom - top) / 5;
      if (sp < 5 || lines.some((y, s) => Math.abs(y - top - s * sp) > sp * 0.14)) continue;
      out.push({ top, bottom, sp, lines, rows });
      i += 5;
    }
    return out;
  }

  function readSystem(at, w, h, { top, bottom, sp, lines }) {
    function sample(x, y) {
      const a = Math.floor(x),
        b = Math.floor(y),
        dx = x - a,
        dy = y - b;
      return (
        (1 - dy) * (at(a, b) * (1 - dx) + at(a + 1, b) * dx) +
        dy * (at(a, b + 1) * (1 - dx) + at(a + 1, b + 1) * dx)
      );
    }
    function classify(x, y) {
      const values = [];
      for (let j = -4.5; j <= 4.5; j++)
        for (let i = -4.5; i <= 4.5; i++) values.push(sample(x + (i * sp) / 10, y + (j * sp) / 10));
      return digit(values);
    }
    function vertical(x, y0, y1) {
      for (let y = Math.ceil(y0); y <= y1; y++) if (at(x, y) < 0.135) return false;
      return true;
    }
    // Horizontal runs below string six. Count distinct levels only where a stem touches.
    const beams = [];
    for (let y = Math.ceil(bottom + 0.23 * sp); y <= Math.min(h - 1, bottom + 3.4 * sp); y++) {
      for (const r of runs(0, w - 1, (x) => at(x, y) > 0.24)) if (r.w > sp * 0.92) beams.push({ ...r, y });
    }
    function duration(x) {
      const ys = [
        ...new Set(beams.filter((r) => r.a <= x + 0.24 * sp && r.b >= x - 0.24 * sp).map((r) => r.y))
      ];
      return 4 * 2 ** Math.min(3, ys.filter((y, i) => !i || y > ys[i - 1] + 1).length);
    }
    const events = [];
    // A slash rises to the right from a long stem crossing the lower strings.
    for (const { c: x, w: width } of runs(0, w - 1, (x) =>
      vertical(x, bottom - 1.65 * sp, bottom - 0.25 * sp)
    )) {
      if (width > sp * 0.48 || vertical(Math.round(x), top + 0.3 * sp, bottom - 0.3 * sp)) continue;
      const diagonal = [0.25, 0.5, 0.75, 1].filter((d) => {
        const y = top + (2.72 - d) * sp;
        return Math.max(...[-0.24, 0, 0.24].map((dx) => sample(x + (d + dx) * sp, y))) > 0.27;
      });
      if (
        diagonal.length >= 3 &&
        sample(x + sp * 0.85, top + sp * 1.65) > 0.2 &&
        sample(x, top + 0.5 * sp) < 0.18
      )
        events.push({ x, slash: true, dur: duration(x) });
    }
    // Group columns carrying ink away from the ruled lines on at least three strings.
    const active = (x) =>
      lines.filter((y) => {
        for (let j = Math.ceil(y - 0.42 * sp); j <= y + 0.42 * sp; j++) {
          if (Math.abs(j - y) > 0.22 * sp && at(x, j) > 0.16) return true;
        }
        return false;
      }).length >= 3;
    const columns = runs(0, w - 1, active);
    // Thin numerals can split into separate lobes. Their rhythm stem supplies
    // a second, independent centre. Merge only within the width of one cell.
    const outer = runs(
      0,
      w - 1,
      (x) =>
        vertical(x, bottom + 0.62 * sp, bottom + 1.18 * sp) || vertical(x, top - 1.85 * sp, top - 1.15 * sp)
    );
    for (const { c: x, w: width } of outer) {
      if (width > 0.38 * sp || vertical(Math.round(x), top + 0.2 * sp, bottom - 0.2 * sp)) continue;
      const pieces = columns.filter((col) => Math.abs(col.c - x) < 0.5 * sp);
      if (!pieces.length) continue;
      const c = pieces[0];
      for (const part of pieces.slice(1)) {
        c.b = part.b;
        columns.splice(columns.indexOf(part), 1);
      }
      c.c = (c.a + c.b) / 2;
      c.w = c.b - c.a + 1;
      if (c.w < 0.46 * sp) c.c = x;
    }
    const bars = [];
    for (const { a, b, c: x, w: width } of columns) {
      if (events.some((e) => x > e.x - 0.45 * sp && x < e.x + 1.55 * sp)) continue;
      if (width < sp * 0.47 && runs(a, b, (k) => vertical(k, top + 0.2 * sp, bottom - 0.2 * sp)).length) {
        bars.push(x);
        continue;
      }
      if (width < sp * 0.16 || width > sp * 1.02) continue;
      const cells = lines.map((y) => classify(x, y));
      const notes = cells.flatMap(({ f }, s) => (f === 10 ? [] : [{ s, f }]));
      if (notes.length < 3) continue;
      const stem = outer.some((o) => Math.abs(o.c - x) < 0.35 * sp);
      if (!stem && !beams.some((r) => x >= r.a && x <= r.b)) continue;
      events.push({ x, dur: duration(x), notes, uncertain: cells.some((c) => c.prob < 0.82) });
    }
    events.sort((a, b) => a.x - b.x);
    const measures = [];
    let prev = -Infinity;
    for (const event of events) {
      if (!measures.length || bars.some((x) => x > prev && x < event.x)) measures.push([]);
      measures.at(-1).push(event);
      prev = event.x;
    }
    return measures;
  }

  function parse(ink, w, h) {
    const at = (x, y) => (x < 0 || x >= w || y < 0 || y >= h ? 0 : ink[y * w + x] / 255);
    const tabs = systems(at, w, h);
    if (!tabs.length) throw Error('NO_STRUM');
    return tabs.flatMap((t) => {
      const chords = readSystem(at,w,h,t);
      if (chords.some(m=>m.some(b=>b.notes)) && chords.some(m=>m.some(b=>b.slash))) return chords;
      const melody = typeof RasterTab !== 'undefined' && RasterTab.read(at,w,h,t,runs,digit);
      if (!melody) throw Error('NO_STRUM');
      return melody;
    });
  }

  function toSong(measures, title) {
    const song = newSong();
    song.title = title;
    song.view.strumChords = measures.some(m=>m.some(b=>b.slash));
    let last = [];
    song.measures = measures.map((events) => {
      const m = newMeasure(),
        warnings = new Set();
      for (const e of events) {
        const b = newBeat(e.dur);
        if(e.paired) warnings.add('오선과 타브 위치로 추정한 단선율이에요. 빠진 음과 쉼표, 박자표를 대조하세요.');
        b.dm = true;
        if (e.slash) b.slash = true;
        else last = e.notes;
        b.notes = last.map((n) => newNote(n.s, n.f));
        if (!last.length) warnings.add('앞 코드가 보이지 않는 빗금이 있어요.');
        if (e.uncertain) warnings.add(e.paired ? '프렛 숫자나 빔 개수가 불분명해요.' : '확신이 낮은 프렛 숫자가 있어요.');
        m.beats.push(b);
      }
      if (measureFill(m) !== measureCapacity(song.ts))
        warnings.add('기본 4/4와 길이가 달라요. 잘린 부분이나 누락된 기호를 확인하세요.');
      if (warnings.size) {
        m.check = true;
        m.checkWhy = [...warnings];
      }
      return m;
    });
    return song;
  }

  function readCanvas(canvas) {
    const w = canvas.width,
      h = canvas.height;
    const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < ink.length; i++)
      ink[i] = Math.round(
        ((255 - (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114)) * data[i * 4 + 3]) /
          255
      );
    return parse(ink, w, h);
  }
  async function importImage(file) {
    const img = await createImageBitmap(file);
    try {
      if (img.width * img.height > 24000000) throw Error('IMAGE_SIZE');
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return toSong(readCanvas(canvas), file.name.replace(/\.[^.]+$/, ''));
    } finally {
      img.close();
    }
  }
  // Image-only PDFs use the very same raster reader. Reject the whole import
  // if a page is unsupported, so no pages silently vanish.
  async function readScans(doc, progress) {
    const measures = [];
    for (let i = 1; i <= doc.numPages; i++) {
      if (progress) progress(i, doc.numPages);
      const page = await doc.getPage(i);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2.5, Math.sqrt(12000000 / (width * height))) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        measures.push(...readCanvas(canvas));
      } finally {
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
    return toSong(measures, '스캔한 타브');
  }
  return { parse, toSong, readCanvas, importImage, readScans };
})();
