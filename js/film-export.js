// WebCodecs로 실제 시간과 무관하게 한 프레임씩 인코딩한다.
const FilmExport = (() => {
  const yieldUI = () => new Promise((resolve) => setTimeout(resolve, 0));
  async function loadMuxer() {
    if (window.Mp4Muxer) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => reject(Error('MP4 저장 모듈을 열 수 없어요. 인터넷 연결 후 다시 시도하세요.'));
      script.src = 'lib/mp4-muxer.js';
      document.head.appendChild(script);
    });
  }
  async function make(plan, view, audio, width, fps, signal, report, volume = 1) {
    if (!window.VideoEncoder || !window.VideoFrame)
      throw Error('이 브라우저에서는 MP4를 저장할 수 없어요. 최신 Chrome 또는 Edge에서 열어 주세요.');
    const height = (width * 16) / 9;
    const bitrate = (width === 1080 ? 9000000 : 4800000) * (fps === 60 ? 1.5 : 1);
    // ArrayBufferTarget은 완성 파일을 메모리에 보관한다.
    if ((bitrate * plan.duration) / 8 > 360e6)
      throw Error('예상 파일이 커요. 마디 구간을 줄이거나 해상도를 낮춰 주세요.');
    const videoConfig = {
      codec: fps === 60 ? 'avc1.42002a' : 'avc1.420028',
      width,
      height,
      bitrate,
      framerate: fps,
      latencyMode: 'realtime',
      avc: { format: 'avc' }
    };
    if (!(await VideoEncoder.isConfigSupported(videoConfig)).supported)
      throw Error('이 기기에서는 해당 H.264 설정을 지원하지 않아요. 720p, 30 fps를 시도하세요.');
    let audioConfig;
    if (audio && window.AudioEncoder) {
      for (const codec of ['mp4a.40.2', 'opus']) {
        const cfg = {
          codec,
          sampleRate: audio.sampleRate,
          numberOfChannels: audio.numberOfChannels,
          bitrate: 160000
        };
        if ((await AudioEncoder.isConfigSupported(cfg)).supported) {
          audioConfig = cfg;
          break;
        }
      }
    }
    if (audio && !audioConfig)
      throw Error('이 기기에서는 오디오 저장을 지원하지 않아요. 소리를 끄거나 다른 브라우저에서 열어 주세요.');
    await loadMuxer();
    const target = new Mp4Muxer.ArrayBufferTarget();
    const mux = new Mp4Muxer.Muxer({
      target,
      video: { codec: 'avc', width, height, frameRate: fps },
      ...(audio
        ? {
            audio: {
              codec: audioConfig.codec === 'opus' ? 'opus' : 'aac',
              sampleRate: audio.sampleRate,
              numberOfChannels: audio.numberOfChannels
            }
          }
        : {}),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    });
    let error = null,
      videoEnc,
      audioEnc;
    const fail = (e) => {
      error = e;
    };
    const check = () => {
      signal.throwIfAborted();
      if (error) throw error;
    };
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      videoEnc = new VideoEncoder({
        output: (data, meta) => {
          try {
            mux.addVideoChunk(data, meta);
          } catch (e) {
            fail(e);
          }
        },
        error: fail
      });
      videoEnc.configure(videoConfig);
      const channels = [];
      if (audio) {
        audioEnc = new AudioEncoder({
          output: (data, meta) => {
            try {
              mux.addAudioChunk(data, meta);
            } catch (e) {
              fail(e);
            }
          },
          error: fail
        });
        audioEnc.configure(audioConfig);
        for (let ch = 0; ch < audio.numberOfChannels; ch++) channels.push(audio.getChannelData(ch));
      }
      const frames = Math.ceil(plan.duration * fps),
        time = (i) => Math.round((i * 1e6) / fps);
      let sample = 0,
        updated = 0;
      for (let i = 0; i < frames; i++) {
        check();
        if (audio) {
          const stop = Math.min(audio.length, Math.round(((i + 1) * audio.sampleRate) / fps));
          const n = stop - sample;
          if (n > 0) {
            const data = new Float32Array(channels.length * n);
            channels.forEach((ch, k) => data.set(ch.subarray(sample, stop), k * n));
            // 인코딩할 조각만 조절한다. 미리보기와 공유하는 원본 버퍼는 그대로 둔다.
            if (volume !== 1) for (let j = 0; j < data.length; j++) data[j] *= volume;
            const packet = new AudioData({
              format: 'f32-planar',
              sampleRate: audio.sampleRate,
              numberOfFrames: n,
              numberOfChannels: channels.length,
              timestamp: Math.round((sample * 1e6) / audio.sampleRate),
              data
            });
            try {
              audioEnc.encode(packet);
            } finally {
              packet.close();
            }
            sample = stop;
          }
        }
        FilmRender.draw(canvas, plan, i / fps, view);
        const frame = new VideoFrame(canvas, { timestamp: time(i), duration: time(i + 1) - time(i) });
        try {
          videoEnc.encode(frame, { keyFrame: i % (2 * fps) === 0 });
        } finally {
          frame.close();
        }
        if (performance.now() - updated > 80) {
          report(i / frames);
          updated = performance.now();
          await yieldUI();
        }
        while (videoEnc.encodeQueueSize > 5 || audioEnc?.encodeQueueSize > 12) {
          check();
          await yieldUI();
        }
      }
      await Promise.all([videoEnc.flush(), audioEnc?.flush()]);
      check();
      mux.finalize();
      report(1);
      return new Blob([target.buffer], { type: 'video/mp4' });
    } finally {
      for (const enc of [videoEnc, audioEnc]) if (enc && enc.state !== 'closed') enc.close();
    }
  }
  return { make };
})();
