/* ──────────────────────────────────────────────────────────────
   audio.js — звук сцены.

   Всё работает и без единого файла: треск очага, ветер, тик часов,
   шорох сметаемого снега и колокольчики на Новый год синтезируются
   через WebAudio. Но в каждый канал можно положить живой файл —
   достаточно указать путь в SLOTS (или задать window.NZ_AUDIO_SLOTS
   до загрузки скрипта). Файл подхватится вместо синтеза.

   SLOTS:
     ambience — зацикленный фон камина (треск, ветер)
     tick     — тик раз в секунду
     brush    — шорох снега при сметании
     chime    — колокольчики/фанфары в полночь
     salute   — залп салюта
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};

  const SLOTS = Object.assign({
    ambience: '',
    tick: '',
    brush: '',
    chime: '',
    salute: ''
  }, global.NZ_AUDIO_SLOTS || {});

  let ac = null, master = null, bus = null;
  let noiseBuf = null;
  let on = false;
  let ready = false;
  let nodes = [];
  let crackleTimer = null;
  let buffers = {};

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

  /* ── файлы, если заданы ────────────────────────────────── */
  function loadManifest() {
    let any = false;
    for (const k in SLOTS) if (SLOTS[k]) any = true;
    if (any) { loadSlots(); return; }

    fetch('assets/audio/manifest.json')
      .then(r => r.ok ? r.json() : null)
      .then(m => {
        if (!m) return;
        let found = false;
        for (const k in SLOTS) {
          if (!SLOTS[k] && m[k]) { SLOTS[k] = m[k]; found = true; }
        }
        if (found) loadSlots();
      })
      .catch(() => { /* остаёмся на синтезе */ });
  }

  function loadSlots() {
    Object.keys(SLOTS).forEach(k => {
      const url = SLOTS[k];
      if (!url) return;
      fetch(url)
        .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(b => new Promise((res, rej) => ac.decodeAudioData(b, res, rej)))
        .then(buf => { buffers[k] = buf; ready = true; })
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
      if (!playBuffer('tick', { gain: 0.5 })) synthTick();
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
