// 같은 프레임 함수가 탐색, 실시간 미리보기, MP4를 모두 그린다.
const FilmRender = (() => {
  const { disc, glow, gradient } = FilmScene;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const fret = (n) => 1690 * (1 - 2 ** (-n / 12)); // 12평균율
  const center = (n) => (n > 0 ? lerp(fret(n - 1), fret(n), 0.6) : -16);
  const angle = -0.526;
  function plan(song, opts) {
    const { flat, base, tk, span, bars, total } = playbackPlan(song, opts);
    const lead = flat[0]?.beat.grace ? 0.07 : 0;
    const beats = flat
      .map(({ beat, mi, onset, ticks }) => ({
        t: lead + tk(onset - base) - (beat.grace ? 0.07 : 0),
        d: beat.grace ? 0.07 : span(onset - base, ticks),
        mi,
        chord: strumLabel(song, song.measures[mi], beat),
        notes: beat.notes.map((n) => ({ ...n, hold: n.holdTicks > 0 && n.holdTicks <= 7680 ? span(onset - base, n.holdTicks) : 0 }))
      }))
      .sort((a, b) => a.t - b.t);
    const played = beats.filter((b) => b.notes.length);
    const next = Array(6),
      held = Array(6);
    // 붙임줄은 새로 뜯지 않는다. 벤딩 끝에서 이어진 음의 줄 위치도 유지한다.
    for (const b of played)
      for (const n of b.notes) {
        if (n.tie) n.heldBend = held[n.s] || 0;
        held[n.s] = n.bend && !n.bend.r ? n.bend.a : n.heldBend || 0;
      }
    for (let i = played.length - 1; i >= 0; i--) {
      const b = played[i];
      for (const n of b.notes) {
        if (next[n.s]) {
          n.to = next[n.s].f;
          n.until = next[n.s].t;
        }
        next[n.s] = { f: n.f, t: b.t };
      }
      const positions = b.notes.map((n) => center(n.f));
      b.pos = (Math.min(...positions) + Math.max(...positions)) / 2;
    }
    for (let i = 0; i < played.length; i++) {
      const b = played[i],
        prev = played[i - 1],
        after = played[i + 1];
      // 가까운 프렛은 화면 안에서 연주하고, 큰 이동만 카메라가 미리 따라간다.
      const target = (b.pos * 4 + (prev?.pos ?? b.pos) + (after?.pos ?? b.pos)) / 6;
      b.focus = Math.max(b.pos - 116, Math.min(b.pos + 116, target));
    }
    const checks = bars
      .filter(({ mi }) => song.measures[mi].check || measureProblem(song, mi))
      .map((b) => b.mi);
    // 보통은 박자에 비례하되, 짧은 음이 몰리는 부분만 최소 폭을 확보한다.
    const px = (120 * song.bpm * opts.speed) / 60;
    let prev = null;
    for (const b of beats) {
      b.x = prev ? prev.x + Math.max(prev.t === b.t ? 0 : 34, (b.t - prev.t) * px) : b.t * px;
      prev = b;
    }
    const scroll = (time) => {
      const k = upper(beats, time),
        a = beats[k - 1],
        b = beats[k];
      if (!a) return time * px;
      if (!b) return a.x + (time - a.t) * px;
      return lerp(a.x, b.x, (time - a.t) / (b.t - a.t));
    };
    return {
      song,
      opts,
      beats,
      maxHold: played.reduce((max,b)=>Math.max(max,...b.notes.map(n=>n.hold)),2.5),
      played,
      lead,
      checks,
      scroll,
      px,
      bars: bars.map((b) => ({ ...b, t: b.t + lead, x: scroll(b.t + lead) })),
      duration: total + lead + 0.25
    };
  }
  function upper(arr, t) {
    let a = 0,
      b = arr.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (arr[m].t <= t + 0.000001) a = m + 1;
      else b = m;
    }
    return a;
  }
  function frameState(p, t) {
    const i = upper(p.played, t) - 1,
      b = p.played[i],
      after = p.played[i + 1];
    let focus = b?.focus ?? after?.focus ?? center(4);
    if (b && after) focus = lerp(focus, after.focus, smooth((t - after.t) / Math.min(0.35, after.t - b.t) + 1));
    const notes = [];
    for (let k = i; k >= 0; k--) {
      const e = p.played[k],
        age = t - e.t;
      if (k < i && age > Math.max(p.maxHold || 2.5, e.d)) break;
      e.notes.forEach((n) => {
        const dur = n.lr && n.until ? n.until - e.t : n.stac ? e.d * 0.45 : n.hold || e.d;
        if (age >= dur || t >= n.until) return;
        const u = clamp(age / dur),
          rise = smooth((age - 0.03) / Math.min(0.2, dur * 0.45));
        const bend = n.bend ? rise * n.bend.a * (n.bend.r ? 1 - smooth((u - 0.6) / 0.32) : 1) : n.heldBend || 0;
        let pos = center(n.f);
        if (n.slide === 'to' && n.to != null)
          pos = lerp(pos, center(n.to), smooth((t - n.until) / Math.min(0.12, dur / 2) + 1));
        if (n.slide === 'in') pos -= 70 * (1 - smooth(age / 0.1));
        if (n.slide === 'out') pos -= 75 * smooth((u - 0.6) / 0.4);
        const shift = (n.s < 3 ? -1 : 1) * bend * 28 + (n.vib ? Math.sin(34.56 * age) * 3 : 0);
        notes.push({ n, age, pos, shift });
      });
      if (notes.length >= 6) break;
    }
    if (notes.length) {
      const pos = notes.map((n) => n.pos);
      const lo = Math.min(...pos),
        hi = Math.max(...pos);
      focus = hi - lo > 382 ? (hi + lo) / 2 : Math.max(hi - 191, Math.min(lo + 191, focus));
    }
    return { notes, focus };
  }
  function line(c, x, y, X, Y, col, width = 1) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(X, Y);
    c.strokeStyle = col;
    c.lineWidth = width;
    c.stroke();
  }
  function label(c, str, x, y, size, col, bold = 600, width = 490) {
    c.fillStyle = col;
    c.font = bold + ' ' + size + 'px "Segoe UI", "Malgun Gothic", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(str, x, y, width);
  }
  function metal(c, y, h) {
    return gradient(c, y, h, ['#151422', '#777786', '#f7ece3', '#fffde6', '#756d6b', '#272633']);
  }
  function head(c, y, w) {
    c.save();
    c.translate(0, y);
    c.scale(w / 90, w / 90);
    c.beginPath();
    c.moveTo(-90, 0);
    c.quadraticCurveTo(-90, -41, -124, -54);
    c.lineTo(-112, -229);
    c.quadraticCurveTo(-110, -254, -78, -251);
    c.quadraticCurveTo(0, -226, 78, -251);
    c.quadraticCurveTo(110, -254, 112, -229);
    c.lineTo(124, -54);
    c.quadraticCurveTo(90, -41, 90, 0);
    c.closePath();
    c.strokeStyle = '#100d16';
    c.lineWidth = 14;
    c.stroke();
    c.strokeStyle = '#cb9970';
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = gradient(c, -248, 250, ['#442b26', '#271820', '#080b14']);
    c.fill();
    for (const sign of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const a = -69 - i * 66,
          x = (87 - i * 5) * sign;
        c.fillStyle = metal(c, a - 10, 20);
        c.fillRect(sign * 120, a - 9, sign * 28, 18);
        c.fillStyle = metal(c, a - 23, 46);
        c.beginPath();
        c.roundRect(sign * 150 - 11, a - 23, 22, 46, 9);
        c.fill();
        disc(c, x, a, 19, '#0a0912');
        disc(c, x, a, 17, metal(c, a - 17, 34));
        disc(c, x, a, 10, '#4c4850');
        disc(c, x, a, 7, metal(c, a - 7, 14));
        line(c, sign * (72 - i * 28.8), 1, x, a, '#d6cbbd', 2);
      }
    c.restore();
  }
  let board;
  function neck(c, state, color) {
    const { notes, focus } = state;
    const project = (z) => (z - focus) / (1 - (z - focus) / 2260);
    const width = (y) => 103 + y * 0.054;
    const stringX = (s, y) => (0.8 - 0.32 * s) * width(y);
    const nut = project(0),
      end = Math.min(project(fret(25)), 680),
      start = Math.max(-790, nut);
    c.save();
    c.translate(266, 608);
    c.rotate(angle);
    if (nut > -730) head(c, nut, width(nut));
    if (end < 620) {
      c.beginPath();
      c.moveTo(-width(end), end - 196);
      c.bezierCurveTo(-288, end - 352, -246, end + 18, -376, end + 172);
      c.lineTo(-480, 800);
      c.lineTo(445, 800);
      c.bezierCurveTo(363, end + 3, 195, end + 116, 164, end - 95);
      c.quadraticCurveTo(155, end - 185, 80, end - 90);
      c.fillStyle = gradient(c, end - 200, 400, ['#9f6743', '#501915', '#170e15', '#090915']);
      c.fill();
      c.fillStyle = metal(c, end + 40, 85);
      c.fillRect(-132, end + 40, 264, 85);
      c.fillStyle = '#11131d';
      c.fillRect(-117, end + 48, 234, 69);
      for (let s = 0; s < 6; s++) disc(c, stringX(s, end + 64), end + 67, 6, '#a09990');
    }
    c.beginPath();
    c.moveTo(-width(start), start);
    c.lineTo(width(start), start);
    c.lineTo(width(end), end);
    c.lineTo(-width(end), end);
    c.closePath();
    c.shadowColor = '#040714aa';
    c.shadowOffsetX = -12;
    c.shadowOffsetY = 12;
    c.shadowBlur = 30;
    c.fillStyle = '#251519';
    c.fill();
    c.shadowColor = 'transparent';
    c.lineWidth = 15;
    c.strokeStyle = '#1e1316';
    c.stroke();
    c.lineWidth = 6;
    c.strokeStyle = '#ddad79';
    c.stroke();
    c.save();
    c.clip();
    board ||= FilmScene.wood();
    c.drawImage(board, -146, nut - 2, 292, project(fret(25)) - nut + 4);
    c.fillStyle = gradient(c, start, end - start, ['#160f29ac', '#6a4b4b26', '#0a071360']);
    c.fillRect(-150, start, 300, end - start);
    c.restore();
    for (let f = 0; f <= 24; f++) {
      const y = project(fret(f)),
        mid = project(center(f)),
        w = width(y);
      if (y < -740 || mid > 620) continue;
      if ([3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(f)) {
        for (const x of f % 12 === 0 ? [-0.32, 0.32] : [0]) {
          disc(c, x * width(mid), mid, 9, '#150e13');
          disc(c, x * width(mid), mid, 8, gradient(c, mid - 8, 16, ['#d5d6c4', '#7d888a', '#eee0c5']));
        }
      }
      const h = f ? 6.5 : 13;
      c.fillStyle = f ? metal(c, y - h / 2, h) : gradient(c, y - 8, 16, ['#7f705e', '#faefd8', '#bd9e82']);
      c.beginPath();
      c.roundRect(-w - 2, y - h / 2, 2 * w + 4, h, 2);
      c.fill();
      if (f) {
        c.save();
        c.translate(width(mid) + 25, mid);
        c.rotate(-angle);
        c.shadowColor = '#000';
        c.shadowBlur = 4;
        const active = notes.some((o) => o.n.f === f);
        label(c, f, 0, 0, active ? 23 : 16, active ? color : '#ffffffbe', active ? 800 : 500);
        c.restore();
      }
    }
    // 줄마다 굵기, 그림자, 진동, 벤딩 방향을 별도로 계산한다.
    for (let s = 0; s < 6; s++) {
      const active = notes.find((o) => o.n.s === s);
      const point = project(active?.pos ?? 0);
      const thick = 1.25 + s * 0.56,
        first = Math.max(nut, -750);
      const curve = new Path2D();
      curve.moveTo(stringX(s, first), first);
      if (active) {
        const x = stringX(s, point) + active.shift;
        curve.lineTo(x, point);
        const amp = 5 * Math.sin(active.age * 89) * Math.exp(-6 * active.age);
        curve.quadraticCurveTo(stringX(s, point + 135) + amp, point + 135, stringX(s, 720), 720);
      } else curve.lineTo(stringX(s, 720), 720);
      for (const [offset, size, col] of [
        [-3, thick + 2, '#100911a8'],
        [0, thick + 1, '#171216'],
        [0, thick, s < 3 ? '#c9ccce' : '#a5927e'],
        [thick * 0.26, thick * 0.32, '#fff6db']
      ]) {
        c.save();
        c.translate(offset, 0);
        c.lineWidth = size;
        c.strokeStyle = col;
        c.stroke(curve);
        c.restore();
      }
      if (active) {
        c.save();
        c.shadowColor = color;
        c.shadowBlur = 10;
        c.strokeStyle = color + 'cc';
        c.lineWidth = 2.2;
        c.stroke(curve);
        c.restore();
      }
    }
    for (const { n, pos, age, shift } of notes) {
      const y = project(pos),
        x = stringX(n.s, y) + shift,
        a = clamp(age / 0.42);
      c.save();
      c.translate(x, y);
      c.rotate(-angle);
      glow(c, 0, 0, 76, color, 0.71);
      if (!n.tie && a < 1) {
        c.strokeStyle = color;
        c.globalAlpha = (1 - a) * 0.9;
        c.lineWidth = 2.2;
        c.beginPath();
        c.arc(0, 0, 19 + 51 * a, 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
      const r = notes.length > 2 ? 14 : 18;
      disc(c, 0, 0, r + 2, '#f4ffff');
      disc(c, 0, 0, r, color);
      label(c, n.dead ? '×' : n.f, 0, -1, r + 2, '#102335', 800);
      c.restore();
    }
    c.restore();
  }
  function technique(n) {
    if (n.bend) return n.bend.a === 1 ? 'full' : n.bend.a === 0.5 ? '½' : String(n.bend.a);
    if (n.hp && n.to != null) return n.to > n.f ? 'H' : 'P';
    if (n.slide) return n.slide === 'out' || n.to < n.f ? '↘' : '↗';
    if (n.vib) return '∿';
    if (n.pm) return 'P.M.';
    if (n.harm) return '◇';
    if (n.tie) return '⌒';
    return '';
  }
  function tab(c, p, t, color) {
    const x = 149,
      y = 142,
      dy = 25;
    const origin = x - p.scroll(t),
      start = t - 150 / p.px;
    const names = TUNINGS[p.song.tuning].midi.map((v) => midiName(v, false));
    for (let s = 0; s < 6; s++) {
      line(c, 53, y + s * dy, 518, y + s * dy, '#d5e2ff68');
      label(c, s === 0 ? names[s].toLowerCase() : names[s], 30, y + s * dy, 14, '#e4e9ff', 500);
    }
    c.save();
    c.beginPath();
    c.rect(50, 84, 467, 216);
    c.clip();
    for (let j = upper(p.bars, start); j < p.bars.length; j++) {
      const bx = origin + p.bars[j].x - 18;
      if (bx > 525) break;
      line(c, bx, y, bx, y + 5 * dy, '#e8ebfb70', 1.3);
      label(c, p.bars[j].mi + 1, bx, 105, 13, '#d1daef', 500);
    }
    glow(c, x, 205, 105, color, 0.1);
    c.shadowColor = color;
    c.shadowBlur = 9;
    line(c, x, 119, x, 286, color, 2.5);
    c.shadowBlur = 0;
    for (let j = upper(p.beats, start); j < p.beats.length; j++) {
      const b = p.beats[j],
        xx = origin + b.x;
      if (xx > 550) break;
      const active = t + 0.000001 >= b.t && t < b.t + b.d,
        col = active ? color : t > b.t ? '#aab2c4' : '#f4f7ff';
      if (!b.notes.length) label(c, '쉼', xx, y + dy * 2.5, 14, col);
      for (const n of b.notes) {
        const yy = y + dy * n.s,
          txt = n.dead ? '×' : String(n.f);
        if (active) glow(c, xx, yy, 27, color, 0.78);
        c.fillStyle = active ? color : '#11182b';
        c.beginPath();
        c.roundRect(xx - (txt.length > 1 ? 14 : 10), yy - 11, txt.length > 1 ? 28 : 20, 22, 6);
        c.fill();
        label(c, txt, xx, yy - 1, b.d <= 0.07 ? 14 : 18, active ? '#101f34' : col, 700);
      }
      const tech = b.notes.map(technique).filter(Boolean)[0];
      if (tech) label(c, tech, xx, 112, 15, col);
      else if (b.chord) label(c, b.chord, xx, 96, b.chord.length > 4 ? 10 : 14, col, 700);
    }
    c.restore();
  }
  function draw(canvas, p, t, view) {
    const c = canvas.getContext('2d', { alpha: false }),
      z = canvas.width / 540;
    c.setTransform(z, 0, 0, z, 0, 0);
    const bg = view.background,
      scale = Math.max(540 / bg.width, 960 / bg.height);
    c.fillStyle = '#0b1020';
    c.fillRect(0, 0, 540, 960);
    c.drawImage(
      bg,
      (540 - bg.width * scale) / 2,
      (960 - bg.height * scale) / 2,
      bg.width * scale,
      bg.height * scale
    );
    for (let j = 0; j < 38; j++) {
      const y = 960 - ((j * 321.9 + t * (7 + (j % 9))) % 960);
      glow(
        c,
        (j * 123.41 + Math.sin(j + t * 0.63) * 15) % 540,
        y,
        2 + (j % 5),
        '#fff0b8',
        0.25 + 0.15 * Math.sin(j + t * 1.3)
      );
    }
    neck(c, frameState(p, t), view.color);
    c.fillStyle = gradient(c, 0, view.showTab ? 373 : 166, [
      '#070c1bf5',
      '#080f22ee',
      '#0c1427ea',
      '#11152fc9',
      '#09122a00'
    ]);
    c.fillRect(0, 0, 540, view.showTab ? 373 : 166);
    if (view.title) {
      label(c, p.song.title || '제목 없음', 270, 45, 24, '#ffffff', 700, 475);
      if (p.song.artist) label(c, p.song.artist, 270, 76, 16, '#c9d1e8', 500);
    }
    if (view.showTab) tab(c, p, t, view.color);
    c.fillStyle = gradient(c, 825, 135, ['#05091900', '#030718af']);
    c.fillRect(0, 825, 540, 135);
    c.fillStyle = view.color;
    c.fillRect(0, 956, (540 * t) / p.duration, 4);
  }
  return { plan, draw, frameState, upper };
})();
