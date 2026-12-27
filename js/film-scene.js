// 정적인 배경은 한 번만 그린다. 랜덤 시드를 고정해 내보낼 때도 같은 풍경을 쓴다.
const FilmScene = (() => {
  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  const palettes = [
    ['#060c21', '#182c58', '#6969a1', '#e6988c', '#553e66', '#090f27', '#fff2cf'],
    ['#160e32', '#632d5b', '#da6863', '#ffcc82', '#a14762', '#210f2b', '#ffedb1'],
    ['#02141f', '#0a4151', '#31969b', '#f5dc9b', '#246076', '#021c2b', '#eaffda']
  ];
  function glow(c, x, y, r, color, amount = 1) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color + '00');
    c.save();
    c.globalAlpha *= amount;
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }
  function gradient(c, y, h, colors) {
    const g = c.createLinearGradient(0, y, 0, y + h);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function disc(c, x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function landscape(index) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const c = canvas.getContext('2d'),
      rand = random(731 + index),
      p = palettes[index];
    c.scale(2, 2);
    const horizon = 674,
      moon = 413;
    c.fillStyle = gradient(c, 0, horizon, p.slice(0, 4));
    c.fillRect(0, 0, 540, 960);
    for (let i = 0; i < 830; i++) {
      const x = rand() * 540,
        y = rand() * 565,
        r = rand() ** 5;
      c.globalAlpha = rand() * (1 - y / 650);
      disc(c, x, y, 0.25 + 0.9 * r, '#fffaf5');
      if (r > 0.85) glow(c, x, y, 6, '#ffeeba', 0.6);
    }
    c.globalAlpha = 1;
    glow(c, moon, 467, 190, p[6], 0.31);
    glow(c, moon, 467, 64, p[6], 0.37);
    disc(c, moon, 467, index === 1 ? 37 : 27, p[6]);
    for (let i = 0; i < 50; i++) {
      const x = rand() * 600,
        y = 431 + rand() * 184;
      c.save();
      c.translate(x, y);
      c.scale(1, 0.018 + rand() * 0.04);
      glow(c, 0, 0, 30 + rand() * 159, p[3], rand() * 0.33);
      c.restore();
    }
    function pine(x, y, h) {
      c.beginPath();
      c.moveTo(x, y - h);
      for (let k = 1; k <= 7; k++) {
        c.lineTo(x + h * k * 0.029, y - h + (h * k) / 7);
        c.lineTo(x + h * k * 0.008, y - h + (h * (k - 0.5)) / 7);
      }
      for (let k = 7; k >= 1; k--) {
        c.lineTo(x - h * k * 0.029, y - h + (h * k) / 7);
        c.lineTo(x - h * (k - 1) * 0.008, y - h + (h * (k - 1.5)) / 7);
      }
      c.fill();
    }
    // 여러 겹의 산 능선. 굴곡 크기가 서로 다른 중점 변위로 바위 윤곽을 만든다.
    for (let j = 0; j < 5; j++) {
      let ridge = [0, 0];
      for (let k = 0; k < 10; k++) {
        const out = [ridge[0]];
        for (let m = 1; m < ridge.length; m++)
          out.push((ridge[m - 1] + ridge[m]) * 0.5 + (rand() - 0.5) * 125 * 0.59 ** k, ridge[m]);
        ridge = out;
      }
      const line = ridge.map((v, i) =>
        Math.min(
          horizon + 6,
          515 + j * 37 + v + 65 * Math.sin(i / 239 + j * 2.3) + 27 * Math.sin(i / 58 + j * 4)
        )
      );
      c.beginPath();
      c.moveTo(0, horizon);
      line.forEach((y, i) => c.lineTo((i * 540) / 1024, y));
      c.lineTo(540, horizon);
      c.closePath();
      c.fillStyle = gradient(c, 420, 260, [p[1], p[4], p[3]]);
      c.fill();
      c.fillStyle = p[5];
      c.globalAlpha = 0.18 + j * 0.15;
      c.fill();
      c.globalAlpha = 1;
      if (j < 3) {
        c.save();
        c.clip();
        for (let i = 0; i < 1024; i++) {
          const x = (i * 540) / 1024,
            y = line[i],
            d = (line[Math.max(i - 7, 0)] - y) * Math.sign(moon - x);
          if (d < 0 || y > 590) continue;
          c.strokeStyle = p[6];
          c.globalAlpha = rand() * 0.25;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x - 5, y + rand() * Math.min(49, 3 * d + 4));
          c.stroke();
        }
        c.restore();
      } else {
        c.fillStyle = p[5];
        c.globalAlpha = 0.18 + j * 0.15;
        line.forEach((y, i) => {
          if (y < horizon - 3) pine((i * 540) / 1024, y + 4, 3 + rand() * (j - 2) * 10);
        });
        c.globalAlpha = 1;
      }
    }
    c.fillStyle = gradient(c, horizon, 300, [p[4], p[1], p[5]]);
    c.fillRect(0, horizon, 540, 300);
    c.save();
    c.beginPath();
    c.rect(0, horizon, 540, 960 - horizon);
    c.clip();
    c.translate(0, 2 * horizon);
    c.scale(1, -1);
    c.globalAlpha = 0.38;
    c.drawImage(canvas, 0, 0, 540, 960);
    c.restore();
    for (let i = 0; i < 1800; i++) {
      const y = rand() * 285,
        x = rand() * 540;
      c.fillStyle = Math.abs(x - moon) < rand() * (50 + y * 0.4) ? p[6] : p[1];
      c.globalAlpha = rand() * 0.26;
      c.fillRect(x, horizon + y, rand() * (2 + y * 0.13), 0.45 + rand());
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 86; i++) {
      const x = rand() ** 2 * 200,
        y = horizon - 2 - rand() * 7;
      glow(c, x, y, 6, '#ffc766', 0.6);
      disc(c, x, y, rand() * 1.1, '#fff6cd');
      c.fillStyle = '#ffe1a433';
      c.fillRect(x, horizon + rand() * 8, 1, rand() * 25);
    }
    c.fillStyle = p[5];
    for (let i = 0; i < 500; i++) {
      const x = rand() * 540;
      const y = 775 + 200 * Math.sin(x / 190) + rand() * 20;
      pine(x, y + 10, rand() * (x < 90 ? 130 : 50));
      c.fillRect(x, y, 6, 200);
    }
    return canvas;
  }
  function wood() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 2400;
    const c = canvas.getContext('2d'),
      rand = random(544);
    c.fillStyle = '#3b2521';
    c.fillRect(0, 0, 512, 2400);
    for (let i = 0; i < 6800; i++) {
      const x = rand() * 520,
        y = rand() * 2700 - 300;
      c.strokeStyle = rand() > 0.51 ? '#0b0809' : '#ae6b45';
      c.globalAlpha = rand() * 0.16;
      c.lineWidth = rand() * 1.8 + 0.3;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + rand() * 5, y + 150, x - 2 + rand() * 5, y + rand() * 530);
      c.stroke();
    }
    c.globalAlpha = 1;
    const g = c.createLinearGradient(0, 0, 512, 0);
    ['#f8bc7a75', '#1c101224', '#100b0f77', '#34242e44', '#0707138c', '#ffcf9270'].forEach((v, i) =>
      g.addColorStop(i / 5, v)
    );
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 2400);
    return canvas;
  }
  return { landscape, wood, disc, glow, gradient };
})();
