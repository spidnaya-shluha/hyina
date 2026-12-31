/* ──────────────────────────────────────────────────────────────
   audio.js — звук сцены.

   Всё работает и без единого файла: треск очага, ветер, тик часов,
   шорох сметаемого снега и колокольчики на Новый год синтезируются
   через WebAudio. Но в каждый канал можно положить живой файл —
   достаточно указать путь в SLOTS (или задать window.NZ_AUDIO_SLOTS
   до загрузки скрипта). Файл подхватится вместо синтеза.

   SLOTS:
     ambience — зацикленный фон камина (треск, ветер)
     tick     — тик часов: длинный файл (>2 с) играет петлёй, короткий — раз в секунду
     brush    — шорох снега при сметании
     chime    — колокольчики/фанфары в полночь
     salute   — залп салюта
     beep     — писк таймера на последних секундах (файл сам ускоряется к нулю)
     voice    — речь в конце отсчёта, звучит в полночь
     music    — песня: играет петлёй, стыки склеены кроссфейдом 5 с
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};

  const SLOTS = Object.assign({
    ambience: '',
    tick: '',
    brush: '',
    chime: '',
    salute: '',
    beep: '',
    voice: '',
    music: ''
  }, global.NZ_AUDIO_SLOTS || {});

  const MUSIC_FADE = 5;          // кроссфейд между повторами песни, секунды
  const MUSIC_GAIN = 0.45;       // музыка тише сцены

  let ac = null, master = null, bus = null;
  let noiseBuf = null;
  let on = false;
  let ready = false;
  let nodes = [];
  let crackleTimer = null;
  let buffers = {};
  let tickLoop = null;           // петля тиканья, если положили длинный файл
  let musicGain = null, musicLoop = null;

  const VOL = 0.55;

  /* ── утилиты ───────────────────────────────────────────── */
  function makeNoise(sec) {
    const len = Math.floor(ac.sampleRate * sec);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;          // чуть коричневого шума
      d[i] = w * 0.6 + last * 3.2;
    }
    return buf;
  }

  function now() { return ac ? ac.currentTime : 0; }

  function track(node) { nodes.push(node); return node; }

  /* ── синтез: треск очага ───────────────────────────────── */
  function pop(strength) {
    if (!ac || !on) return;
    const t = now();
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 0.75 + Math.random() * 0.7;

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 800 + Math.random() * 2400;
    bp.Q.value = 1.2 + Math.random();

    const g = ac.createGain();
    const d = 0.03 + Math.random() * 0.13;
    const amp = (0.12 + Math.random() * 0.4) * (strength == null ? 1 : strength);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);

    src.connect(bp).connect(g).connect(bus);
    src.start(t, Math.random() * 1.5, d + 0.05);
    src.stop(t + d + 0.06);
  }

  function scheduleCrackle() {
    clearInterval(crackleTimer);
    crackleTimer = setInterval(() => {
      if (!on || !ac) return;
      if (Math.random() < 0.55) {
        pop(1);
        if (Math.random() < 0.28) setTimeout(() => pop(0.7), 25 + Math.random() * 70);
        if (Math.random() < 0.08) setTimeout(() => pop(1.3), 60 + Math.random() * 120);
      }
    }, 130);
  }

  function startAmbience() {
    if (!ac || nodes.length) return;

    // шипение дров
    const hiss = ac.createBufferSource();
    hiss.buffer = noiseBuf;
    hiss.loop = true;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620;
    lp.Q.value = 0.6;
    const hg = ac.createGain();
    hg.gain.value = 0.075;
    hiss.connect(lp).connect(hg).connect(bus);
    hiss.start();
    track(hiss);

    // ветер за окном: узкая полоса с медленным LFO
    const wind = ac.createBufferSource();
    wind.buffer = noiseBuf;
    wind.loop = true;
    wind.playbackRate.value = 0.7;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340;
    bp.Q.value = 0.9;
    const wg = ac.createGain();
    wg.gain.value = 0.05;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ac.createGain();
    lfoGain.gain.value = 0.035;
    lfo.connect(lfoGain).connect(wg.gain);
    wind.connect(bp).connect(wg).connect(bus);
    wind.start();
    lfo.start();
    track(wind); track(lfo);

    // сверхнизкая «комната»
    const room = ac.createOscillator();
    room.type = 'sine';
    room.frequency.value = 47;
    const rg = ac.createGain();
    rg.gain.value = 0.012;
    room.connect(rg).connect(bus);
    room.start();
    track(room);

    scheduleCrackle();
  }

  function stopAmbience() {
    clearInterval(crackleTimer);
    nodes.forEach(n => { try { n.stop ? n.stop() : n.disconnect(); } catch (e) {} });
    nodes = [];
  }

  /* ── синтез: тик часов ─────────────────────────────────── */
  function synthTick() {
    const t = now();
    [2350, 3700].forEach((f, i) => {
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ac.createGain();
      const amp = i ? 0.02 : 0.035;
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (i ? 0.018 : 0.03));
      o.connect(g).connect(bus);
      o.start(t);
      o.stop(t + 0.05);
    });
  }

  /* ── синтез: шорох снега ───────────────────────────────── */
  function synthBrush(speed) {
    const t = now();
    const d = 0.16 + Math.min(0.3, speed / 3000);
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 1.1 + Math.random() * 0.5;

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(700, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + d);

    const g = ac.createGain();
    const amp = Math.min(0.32, 0.05 + speed / 5200);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);

    src.connect(bp).connect(g).connect(bus);
    src.start(t, Math.random(), d + 0.05);
    src.stop(t + d + 0.06);
  }

  /* ── синтез: колокольчики ──────────────────────────────── */
  function synthChime() {
    const base = 659.25;                     // E5
    const parts = [1, 2.01, 2.98, 4.21, 5.43];
    const gains = [0.16, 0.09, 0.055, 0.03, 0.018];
    const t0 = now();
    parts.forEach((p, i) => {
      for (let k = 0; k < 2; k++) {
        const t = t0 + k * 0.42 + i * 0.004;
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.value = base * p * (k ? 1.5 : 1);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gains[i] * 1.4, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
        o.connect(g).connect(bus);
        o.start(t);
        o.stop(t + 2.7);
      }
    });
  }

  /* ── синтез: салют ─────────────────────────────────────── */
  function synthSalute() {
    const t = now();
    // хлопок
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.4, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    src.connect(lp).connect(g).connect(bus);
    src.start(t);
    src.stop(t + 0.55);

    // низ
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    const og = ac.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.28, t + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(og).connect(bus);
    o.start(t);
    o.stop(t + 0.75);
  }

  /* ── музыка: петля без пауз, кроссфейд 5 с ─────────────── */
  /**
   * Кладёт буфер в петлю так, чтобы стыка не было слышно: следующая копия
   * стартует за `fade` секунд до конца предыдущей, вход и выход идут по
   * equal-power кривым (sin/cos), поэтому суммарная громкость на стыке не
   * проваливается. Планировщик держит очередь на несколько секунд вперёд,
   * так что паузы не возникает даже если вкладку подтормозило.
   */
  /* equal-power кривые для кроссфейда */
  function rampCurves(n) {
    const N = n || 64;
    const rise = new Float32Array(N), fall = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i / (N - 1)) * Math.PI / 2;
      rise[i] = Math.sin(a);
      fall[i] = Math.cos(a);
    }
    return { rise, fall };
  }

  /* одна копия трека: вход по rise, уход по fall ровно к началу следующей */
  function placeCopy(actx, buffer, out, t0, cfg) {
    const { fade, step, rise, fall, isFirst } = cfg;
    const src = actx.createBufferSource();
    src.buffer = buffer;
    const g = actx.createGain();
    const inT = isFirst ? Math.min(1.6, fade) : fade;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.setValueCurveAtTime(rise, t0, inT);
    g.gain.setValueAtTime(1, t0 + step);
    g.gain.setValueCurveAtTime(fall, t0 + step, fade);
    src.connect(g);
    g.connect(out);
    src.start(t0);
    src.stop(t0 + buffer.duration + 0.05);
    return src;
  }

  function crossfadeLoop(actx, buffer, out, opts) {
    const o = opts || {};
    const dur = buffer.duration;
    const fade = Math.min(o.fade != null ? o.fade : MUSIC_FADE, Math.max(0.25, dur * 0.4));
    const step = Math.max(0.5, dur - fade);      // сдвиг между копиями
    const { rise, fall } = rampCurves(64);

    const nodes = [];
    const times = [];                            // когда стартует каждая копия
    let alive = true;

    function place(t0, isFirst) {
      const src = placeCopy(actx, buffer, out, t0, { fade, step, rise, fall, isFirst });
      nodes.push(src);
      times.push(+t0.toFixed(3));
      if (nodes.length > 8) nodes.shift();
    }

    let next = actx.currentTime + 0.12;
    place(next, true);
    next += step;

    const timer = setInterval(() => {
      if (!alive) return;
      const horizon = actx.currentTime + fade + 1.5;
      while (next < horizon) { place(next, false); next += step; }
    }, 400);

    return {
      fade, step, duration: dur, times,
      get scheduled() { return nodes.length; },
      stop() {
        alive = false;
        clearInterval(timer);
        const t = actx.currentTime;
        for (const src of nodes) { try { src.stop(t + 0.08); } catch (e) {} }
        nodes.length = 0;
      }
    };
  }

  function startMusic() {
    if (!ac || !buffers.music || musicLoop) return;
    musicGain = ac.createGain();
    musicGain.gain.value = MUSIC_GAIN;
    musicGain.connect(bus);
    musicLoop = crossfadeLoop(ac, buffers.music, musicGain, { fade: MUSIC_FADE });
  }

  function stopMusic() {
    if (musicLoop) { musicLoop.stop(); musicLoop = null; }
    if (musicGain) { try { musicGain.disconnect(); } catch (e) {} musicGain = null; }
  }

  let musicLoading = false;
  /* песня тяжёлая: качаем и декодируем в момент включения звука */
  function loadMusic() {
    if (!ac || musicLoading || buffers.music || !SLOTS.music) return;
    musicLoading = true;
    fetch(SLOTS.music)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(b => new Promise((res, rej) => ac.decodeAudioData(b, res, rej)))
      .then(buf => { buffers.music = buf; if (on) startMusic(); })
      .catch(() => { /* нет файла — просто без музыки */ })
      .then(() => { musicLoading = false; });
  }

  /* длинный файл тиканья играем петлёй, а не «раз в секунду» */
  function startTickLoop() {
    if (!ac || !buffers.tick || tickLoop) return;
    if (buffers.tick.duration < 2) return;
    const src = ac.createBufferSource();
    src.buffer = buffers.tick;
    src.loop = true;
    const g = ac.createGain();
    g.gain.value = 0.5;
    src.connect(g).connect(bus);
    src.start();
    tickLoop = src;
  }

  function stopTickLoop() {
    if (!tickLoop) return;
    try { tickLoop.stop(); } catch (e) {}
    tickLoop = null;
  }

  /* ── файлы, если заданы ────────────────────────────────── */
  function loadManifest() {
    // в однофайловой сборке все слоты уже прописаны — манифест не нужен
    if (global.NZ_AUDIO_LOCKED) { loadSlots(); return; }

    // слоты, заданные снаружи (window.NZ_AUDIO_SLOTS), главнее манифеста,
    // но пустые каналы всё равно добираем из manifest.json
    fetch('assets/audio/manifest.json')
      .then(r => r.ok ? r.json() : null)
      .then(m => { if (m) for (const k in SLOTS) { if (!SLOTS[k] && m[k]) SLOTS[k] = m[k]; } })
      .catch(() => { /* остаёмся на синтезе */ })
      .then(() => loadSlots());
  }

  function loadSlots() {
    Object.keys(SLOTS).forEach(k => {
      if (k === 'music') return;                 // песню тянем только по кнопке «звук»
      const url = SLOTS[k];
      if (!url) return;
      fetch(url)
        .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(b => new Promise((res, rej) => ac.decodeAudioData(b, res, rej)))
        .then(buf => {
          buffers[k] = buf;
          ready = true;
          if (!on) return;
          if (k === 'music') startMusic();
          if (k === 'tick') startTickLoop();
        })
        .catch(() => { /* молча остаёмся на синтезе */ });
    });
  }

  function playBuffer(kind, opts) {
    const buf = buffers[kind];
    if (!buf) return false;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const g = ac.createGain();
    g.gain.value = (opts && opts.gain) || 0.8;
    src.connect(g).connect(bus);
    src.start();
    return true;
  }

  /* ── управление ────────────────────────────────────────── */
  function ensureCtx() {
    if (ac) return true;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return false;
    try { ac = new AC(); } catch (e) { return false; }

    master = ac.createGain();
    master.gain.value = 0;
    master.connect(ac.destination);

    bus = ac.createGain();
    bus.gain.value = 0.9;
    bus.connect(master);

    noiseBuf = makeNoise(2.4);
    loadManifest();
    return true;
  }

  const api = {
    SLOTS,
    crossfadeLoop,
    utils: { rampCurves, placeCopy },
    /* состояние звука — для отладки и тестов */
    get state() {
      return {
        on, ready,
        buffers: Object.keys(buffers),
        tickLoop: !!tickLoop,
        musicLoading,
        music: musicLoop ? { fade: musicLoop.fade, step: musicLoop.step, times: musicLoop.times.slice() } : null
      };
    },

    async enable() {
      if (!ensureCtx()) return false;
      if (ac.state === 'suspended') { try { await ac.resume(); } catch (e) {} }
      on = true;
      if (buffers.ambience) {
        if (!nodes.length) {
          const src = ac.createBufferSource();
          src.buffer = buffers.ambience;
          src.loop = true;
          const g = ac.createGain();
          g.gain.value = 0.5;
          src.connect(g).connect(bus);
          src.start();
          track(src);
        }
      } else {
        startAmbience();
      }
      startTickLoop();
      startMusic();
      loadMusic();
      const t = now();
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(VOL, t + 1.4);
      save(true);
      return true;
    },

    disable() {
      if (!ac) return;
      const t = now();
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0.0001, t + 0.5);
      on = false;
      clearInterval(crackleTimer);
      stopTickLoop();
      stopMusic();
      save(false);
    },

    toggle() {
      if (on) { this.disable(); return false; }
      this.enable();
      return true;
    },

    get isOn() { return on; },

    tick() {
      if (!on || !ac) return;
      if (tickLoop) return;                      // тиканье уже идёт петлёй
      if (!playBuffer('tick', { gain: 0.5 })) synthTick();
    },

    /* последние секунды: файл писка сам ускоряется к нулю */
    countdown() {
      if (!on || !ac) return false;
      return playBuffer('beep', { gain: 0.55 });
    },

    /* приглушить музыку на время речи/салюта */
    duck(k, sec) {
      if (!musicGain || !ac) return;
      const t = now();
      const lvl = MUSIC_GAIN * (k == null ? 0.28 : k);
      const dur = sec == null ? 4 : sec;
      const g = musicGain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(lvl, t + 0.7);
      g.setValueAtTime(lvl, t + dur);
      g.linearRampToValueAtTime(MUSIC_GAIN, t + dur + 1.8);
    },

    /* речь в конце отсчёта — в полночь */
    say() {
      if (!on || !ac) return false;
      return playBuffer('voice', { gain: 0.95 });
    },

    brush(speed) {
      if (!on || !ac) return;
      if (!playBuffer('brush', { gain: Math.min(0.9, 0.15 + speed / 4000) })) synthBrush(speed);
    },

    chime() {
      if (!on || !ac) return;
      if (!playBuffer('chime', { gain: 0.9 })) synthChime();
    },

    salute() {
      if (!on || !ac) return;
      if (!playBuffer('salute', { gain: 0.8 })) synthSalute();
    },

    /* восстановление после возврата на вкладку */
    resume() {
      if (!ac || !on) return;
      if (ac.state === 'suspended') ac.resume();
    }
  };

  function save(v) {
    try { localStorage.setItem('ny-sound', v ? '1' : '0'); } catch (e) {}
  }
  api.previous = () => {
    try { return localStorage.getItem('ny-sound') === '1'; } catch (e) { return false; }
  };

  NZ.Audio = api;
})(window);
