// 열 때마다 편집기에서 최신 악보를 가져온다. 영상 설정은 악보를 변경하지 않는다.
(() => {
  const dialog = $('film'),
    canvas = $('filmCanvas'),
    seek = $('filmSeek'),
    play = $('filmPlay');
  const volume = $('filmVolume'),
    mute = $('filmMute'),
    soundOn = $('filmSound');
  const fields = $('filmFields'),
    from = $('filmFrom'),
    to = $('filmTo'),
    rate = $('filmRate');
  const save = $('filmSave'),
    cancel = $('filmCancel'),
    progress = $('filmProgress'),
    notice = $('filmMsg');
  let plan,
    view = { color: '#65daff', title: true, showTab: true },
    pos = 0,
    buffer,
    ctx,
    gain,
    source;
  let preparing = false,
    lastAudible = 25;
  let startTime = 0,
    raf = 0,
    run = 0,
    job = null,
    playing = false,
    scene = 0,
    last = 0;
  const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const scenes = [...$('filmScenes').querySelectorAll('button')];
  const colors = [...dialog.querySelectorAll('[data-glow]')];
  for (let i = 25; i <= 150; i += 5) rate.add(new Option(i + '%', i));
  const message = (text, err = false) => {
    notice.textContent = text;
    notice.classList.toggle('error', err);
  };
  function info() {
    message(
      !plan?.played.length
        ? '이 구간에 음이 없어요. 악보에서 프렛을 입력하거나 다른 구간을 선택하세요.'
        : plan.duration > 600
          ? '10분 이내로 구간을 줄여 주세요.'
          : !soundOn.checked
            ? '음소거 상태예요. MP4도 소리 없이 저장돼요.'
            : '현재 악보와 재생 탭의 기타 톤을 사용해요.'
    );
  }
  function draw() {
    if (!plan || !view.background) return;
    FilmRender.draw(canvas, plan, pos, view);
    seek.value = pos;
    $('filmTime').textContent = clock(pos);
    const bar = plan.bars[Math.max(0, FilmRender.upper(plan.bars, pos) - 1)];
    $('filmInfo').textContent = [
      song.title,
      bar.mi + 1 + '마디',
      Math.round(song.bpm * plan.opts.speed) + ' BPM'
    ].join('  ·  ');
  }
  function setPlaying(on) {
    playing = on;
    $('filmSymbol').setAttribute('d', on ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3L21 12 6 21z');
    play.setAttribute('aria-label', on ? '일시정지' : '재생');
  }
  function stop() {
    run++;
    cancelAnimationFrame(raf);
    if (source) {
      source.stop();
      source.disconnect();
      source = null;
    }
    if (preparing) info();
    preparing = false;
    setPlaying(false);
  }
  function update() {
    stop();
    pos = 0;
    buffer = null;
    const opts = { from: +from.value - 1, to: +to.value - 1, speed: +rate.value / 100 };
    plan = FilmRender.plan(song, opts);
    const valid = !!plan.played.length && plan.duration > 0 && plan.duration <= 600;
    for (const el of [save, play, seek, $('filmPrev'), $('filmNext')]) el.disabled = !valid || !!job;
    const check = $('filmCheck');
    check.hidden = !plan.checks.length;
    check.textContent = '확인 필요 ' + plan.checks.length + '곳 · ' + (plan.checks[0] + 1) + '마디로 이동 →';
    seek.max = plan.duration;
    $('filmLength').textContent = clock(plan.duration);
    info();
    draw();
  }
  async function sound() {
    if (!buffer) {
      const offline = new OfflineAudioContext(2, Math.ceil(plan.duration * 48000), 48000);
      // 한 번만 합성하고 미리보기와 MP4에서 각각 마지막에 음량을 적용한다.
      buffer = createTabPlayer(offline)(song, plan.opts, plan.lead, 1);
      const current = buffer;
      try {
        await current;
      } catch (e) {
        if (buffer === current) buffer = null;
        throw e;
      }
    }
    return buffer;
  }
  async function startAudio(id, catchUp = false) {
    preparing = true;
    try {
      ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (!gain) {
        gain = ctx.createGain();
        gain.connect(ctx.destination);
      }
      await ctx.resume();
      if (id !== run) return;
      if (!buffer) message('기타 소리를 준비하고 있어요…');
      const audio = await sound();
      if (id !== run) return;
      // 무음으로 시작했다가 소리를 켜면 진행 중인 화면에 맞춰 합류한다.
      if (catchUp) pos = Math.min(plan.duration, performance.now() / 1000 - startTime);
      if (pos >= plan.duration) return;
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(+volume.value / 100, ctx.currentTime);
      source = ctx.createBufferSource();
      source.buffer = audio;
      source.connect(gain);
      startTime = ctx.currentTime - pos;
      source.start(0, pos);
      info();
    } finally {
      if (id === run) preparing = false;
    }
  }
  async function toggle() {
    if (job || play.disabled) return;
    if (playing) {
      stop();
      return;
    }
    const id = ++run;
    setPlaying(true);
    if (pos >= plan.duration - 0.001) pos = 0;
    try {
      if (soundOn.checked) {
        await startAudio(id);
        if (id !== run) return;
      } else startTime = performance.now() / 1000 - pos;
      info();
      const tick = () => {
        if (id !== run) return;
        pos = Math.min(
          plan.duration,
          Math.max(0, (source ? ctx.currentTime : performance.now() / 1000) - startTime)
        );
        draw();
        if (pos >= plan.duration) stop();
        else raf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      if (id === run) {
        stop();
        message('재생 오류 · ' + e.message, true);
      }
    }
  }
  function step(dir) {
    if (job || play.disabled) return;
    stop();
    const idx = FilmRender.upper(plan.played, pos + dir * 0.002);
    pos = plan.played[Math.max(0, Math.min(plan.played.length - 1, idx + (dir < 0 ? -1 : 0)))].t;
    draw();
  }
  function applyScene(n, photo) {
    scene = n;
    view.background = photo || FilmScene.landscape(n);
    scenes.forEach((b, i) => b.setAttribute('aria-pressed', i === n));
    $('filmUpload').textContent = n === -1 ? '✓ 사진 변경' : '＋ 사진 열기';
    draw();
  }
  function open() {
    if (pending) commitPending();
    Player.stop();
    closePopup();
    last = song.measures.length - 1;
    while (last > 0 && !song.measures[last].beats.length) last--;
    const loop = $('loopOn').checked;
    from.max = to.max = song.measures.length;
    from.value = loop ? Math.max(1, Math.min(last + 1, +$('loopA').value || 1)) : 1;
    to.value = loop ? Math.max(+from.value, Math.min(+to.max, +$('loopB').value || last + 1)) : last + 1;
    rate.value = $('speed').value;
    restoreVolume();
    dialog.showModal();
    dialog.scrollTop = 0;
    if (!view.background) {
      scenes.forEach((b, i) => {
        const img = FilmScene.landscape(i);
        b.querySelector('canvas').getContext('2d').drawImage(img, 0, 655, 1080, 930, 0, 0, 180, 92);
        if (i === scene) view.background = img;
        b.setAttribute('aria-pressed', i === scene);
      });
    }
    update();
  }
  $('openFilm').onclick = open;
  $('filmClose').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    job?.abort();
    stop();
    plan = null;
    buffer = null;
    ctx?.suspend();
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.target.matches('input,select') || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.target === mute && e.key === ' ') return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) toggle();
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  $('filmCheck').onclick = () => {
    if (job) return;
    sel = { mi: plan.checks[0], bi: 0, s: 0 };
    dialog.close();
    showTab('input');
    render();
    requestAnimationFrame(() => {
      const el = scoreEl.querySelector('[data-measure="' + sel.mi + '"]');
      if (el) {
        el.scrollIntoView({ block: 'center' });
        openPopup('measure', el);
      }
    });
  };
  $('filmAll').onclick = () => {
    from.value = 1;
    to.value = last + 1;
    update();
  };
  for (const field of [from, to, rate])
    field.onchange = () => {
      for (const input of [from, to])
        input.value = Math.max(1, Math.min(+input.max, Math.round(+input.value || 1)));
      if (+from.value > +to.value) {
        if (field === from) to.value = from.value;
        else from.value = to.value;
      }
      update();
    };
  $('filmText').onchange = (e) => {
    view.title = e.target.checked;
    draw();
  };
  $('filmTab').onchange = (e) => {
    view.showTab = e.target.checked;
    draw();
  };
  const volumeKey = 'gtab-film-volume';
  function restoreVolume() {
    if (volume.dataset.ready) return;
    volume.dataset.ready = '1';
    let level = Math.min(25, Math.round(Player.getVolume() * 100));
    try {
      const pref = JSON.parse(localStorage.getItem(volumeKey));
      if (Number.isInteger(pref?.level) && pref.level >= 0 && pref.level <= 100) level = pref.level;
      if (Number.isInteger(pref?.last) && pref.last > 0 && pref.last <= 100) lastAudible = pref.last;
    } catch {}
    setVolume(level, false);
  }
  function setVolume(level, persist = true) {
    const audible = level > 0;
    if (audible) lastAudible = level;
    volume.value = level;
    $('filmVolumeValue').textContent = level + '%';
    volume.setAttribute('aria-valuetext', level + '%');
    soundOn.checked = audible;
    mute.setAttribute('aria-pressed', String(!audible));
    mute.title = audible ? '음소거' : '음소거 해제';
    if (!persist) return;
    try {
      localStorage.setItem(volumeKey, JSON.stringify({ level, last: lastAudible }));
    } catch {}
    if (source) gain.gain.setTargetAtTime(level / 100, ctx.currentTime, 0.01);
    else if (playing && audible && !preparing) {
      const id = run;
      startAudio(id, true).catch((e) => {
        if (id !== run) return;
        stop();
        message('재생 오류 · ' + e.message, true);
      });
    }
    if (!preparing) info();
  }
  volume.oninput = () => setVolume(+volume.value);
  mute.onclick = () => setVolume(soundOn.checked ? 0 : lastAudible);
  soundOn.onchange = () => setVolume(soundOn.checked ? lastAudible : 0);
  $('filmUpload').onclick = () => $('filmPhoto').click();
  $('filmPhoto').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    try {
      const image = await createImageBitmap(file);
      if (job || !dialog.open) {
        image.close();
        return;
      }
      const bg = document.createElement('canvas');
      bg.width = 1080;
      bg.height = 1920;
      const k = Math.max(1080 / image.width, 1920 / image.height);
      bg.getContext('2d').drawImage(
        image,
        (1080 - image.width * k) / 2,
        (1920 - image.height * k) / 2,
        image.width * k,
        image.height * k
      );
      image.close();
      applyScene(-1, bg);
    } catch {
      message('이미지를 읽지 못했어요. JPG 또는 PNG를 사용하세요.', true);
    }
  };
  scenes.forEach((b, i) => (b.onclick = () => applyScene(i)));
  colors.forEach((b) => {
    b.style.background = b.dataset.glow;
    b.setAttribute('aria-pressed', b.dataset.glow === view.color);
    b.onclick = () => {
      view.color = b.dataset.glow;
      colors.forEach((c) => c.setAttribute('aria-pressed', c === b));
      draw();
    };
  });
  play.onclick = canvas.onclick = toggle;
  seek.oninput = () => {
    stop();
    pos = +seek.value;
    draw();
  };
  $('filmPrev').onclick = () => step(-1);
  $('filmNext').onclick = () => step(1);
  function lock(on) {
    fields.disabled = on;
    save.hidden = on;
    cancel.hidden = progress.hidden = !on;
    for (const el of [play, seek, volume, mute, $('filmPrev'), $('filmNext'), $('filmCheck')]) el.disabled = on;
    $('filmClose').disabled = on;
  }
  dialog.oncancel = (e) => {
    if (job) {
      e.preventDefault();
      job.abort();
    }
  };
  cancel.onclick = () => job?.abort();
  save.onclick = async () => {
    if (job || save.disabled) return;
    stop();
    job = new AbortController();
    lock(true);
    progress.value = 0;
    message('영상을 준비하고 있어요…');
    try {
      const level = +volume.value / 100;
      const audio = level ? await sound() : null;
      job.signal.throwIfAborted();
      const blob = await FilmExport.make(
        plan,
        view,
        audio,
        +$('filmSize').value,
        +$('filmFPS').value,
        job.signal,
        (p) => {
          progress.value = p;
          message('MP4 만드는 중 · ' + Math.floor(p * 100) + '%');
        },
        level
      );
      downloadBlob(blob, safeName() + '_' + from.value + '-' + to.value + '.mp4');
      message('저장 완료 · ' + (blob.size / 1e6).toFixed(1) + ' MB');
    } catch (e) {
      message(job.signal.aborted ? '내보내기를 취소했어요.' : '저장 오류 · ' + e.message, !job.signal.aborted);
    } finally {
      lock(false);
      job = null;
    }
  };
})();
