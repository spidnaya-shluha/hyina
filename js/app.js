/* ──────────────────────────────────────────────────────────────
   app.js — сборка сцены: таймер, часы, снег, звук, Telegram
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const NZ = window.NZ;
  const stage = document.getElementById('stage');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── Telegram Mini App ─────────────────────────────────── */
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor('#050302');
      if (tg.setBackgroundColor) tg.setBackgroundColor('#050302');
      if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      if (tg.onEvent) {
        tg.onEvent('viewportChanged', () => {
          if (tg.viewportStableHeight) {
            document.documentElement.style.setProperty('--vh', tg.viewportStableHeight + 'px');
          }
          scheduleRelayout();
        });
      }
    } catch (e) { /* обычный браузер */ }
  }

  /* ── инициализация слоёв ───────────────────────────────── */
  NZ.Clock.init();
  NZ.Chain.build();
  NZ.Snow.init(stage, { reduced });
  NZ.Caps.init(stage);
  NZ.Fire.init(stage);
  NZ.Salute.init(stage);

  /* ── указатель: рука в снегу ───────────────────────────── */
  const ptr = { x: null, y: null, t: 0, speed: 0, down: false };
  let hintGone = false;
  let brushSoundAt = 0;

  function stagePoint(e) {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function hideHint() {
    if (hintGone) return;
    const h = document.getElementById('hint');
    if (h) h.classList.add('is-gone');
    hintGone = true;
  }

  function onPointerMove(e) {
    const p = stagePoint(e);
    const now = performance.now();
    if (ptr.x == null) { ptr.x = p.x; ptr.y = p.y; ptr.t = now; return; }

    const dt = Math.max(0.008, Math.min(0.06, (now - ptr.t) / 1000));
    const vx = (p.x - ptr.x) / dt;
    const vy = (p.y - ptr.y) / dt;
    const speed = Math.hypot(vx, vy);

    ptr.x = p.x; ptr.y = p.y; ptr.t = now; ptr.speed = speed;

    NZ.Snow.pointer(p.x, p.y, dt);
    NZ.Caps.brush(p.x, p.y, vx, vy, dt);

    if (speed > 900) {
      NZ.Snow.gust(Math.min(240, speed * 0.12));
      hideHint();
    }
    if (speed > 420 && now - brushSoundAt > 150) {
      brushSoundAt = now;
      NZ.Audio.brush(speed);
    }
  }

  function onPointerDown(e) {
    ptr.x = null;
    ptr.down = true;
    NZ.Audio.resume();
    const p = stagePoint(e);
    // точечное касание тоже стряхивает снег
    NZ.Snow.pointer(p.x, p.y, 0.016);
  }

  function onPointerUp() {
    ptr.down = false;
    ptr.x = null;
    NZ.Caps.endStroke();
  }

  if (window.PointerEvent) {
    stage.addEventListener('pointermove', onPointerMove, { passive: true });
    stage.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    stage.addEventListener('pointerleave', () => {
      NZ.Snow.pointerOut();
      NZ.Caps.endStroke();
      ptr.x = null;
    });
  } else {
    stage.addEventListener('mousemove', onPointerMove);
    stage.addEventListener('touchmove', e => {
      const t = e.touches[0];
      if (t) onPointerMove({ clientX: t.clientX, clientY: t.clientY });
    }, { passive: true });
  }

  /* встряхивание телефона — снег осыпается */
  let shakeCooldown = 0;
  if (window.DeviceMotionEvent) {
    window.addEventListener('devicemotion', e => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const power = Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0);
      const now = performance.now();
      if (power > 32 && now - shakeCooldown > 700) {
        shakeCooldown = now;
        NZ.Caps.shakeOff(Math.min(1, (power - 32) / 20));
        NZ.Snow.gust(120);
        NZ.Audio.brush(1400);
        hideHint();
      }
    }, { passive: true });
  }

  /* ── звук ──────────────────────────────────────────────── */
  const soundBtn = document.getElementById('soundBtn');
  function syncSoundBtn(on) {
    if (!soundBtn) return;
    soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    soundBtn.setAttribute('aria-label', on ? 'Выключить звук' : 'Включить звук');
  }
  syncSoundBtn(false);

  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      const on = NZ.Audio.toggle();
      syncSoundBtn(on);
      NZ.Audio.tick();
      if (tg && tg.HapticFeedback) {
        try { tg.HapticFeedback.impactOccurred('light'); } catch (e) {}
      }
    });
  }

  /* включаем звук, если его уже включали раньше и страница в фокусе */
  if (NZ.Audio.previous() && tg && tg.isExpanded) {
    // в Telegram звук по-прежнему требует жеста — включаем на первом касании
    const once = () => {
      if (NZ.Audio.enable()) syncSoundBtn(true);
      window.removeEventListener('pointerdown', once);
    };
    window.addEventListener('pointerdown', once, { once: true });
  }

  /* ── DOM таймера ───────────────────────────────────────── */
  const el = {
    title: document.getElementById('title'),
    now: document.getElementById('nowLabel'),
    year: document.getElementById('yearLabel'),
    num: {
      days: document.getElementById('num-days'),
      hours: document.getElementById('num-hours'),
      minutes: document.getElementById('num-minutes'),
      seconds: document.getElementById('num-seconds')
    },
    lbl: {
      days: document.getElementById('lbl-days'),
      hours: document.getElementById('lbl-hours'),
      minutes: document.getElementById('lbl-minutes'),
      seconds: document.getElementById('lbl-seconds')
    },
    sr: document.getElementById('watchSr'),
    greet: document.getElementById('greet'),
    greetYear: document.getElementById('greetYear')
  };

  const LABELS = {
    days: ['ДЕНЬ', 'ДНЯ', 'ДНЕЙ'],
    hours: ['ЧАС', 'ЧАСА', 'ЧАСОВ'],
    minutes: ['МИНУТА', 'МИНУТЫ', 'МИНУТ'],
    seconds: ['СЕКУНДА', 'СЕКУНДЫ', 'СЕКУНД']
  };

  let lastKey = '';
  let lastSec = -1;
  let partyStarted = false;
  let lastSalvo = 0;
  let countdownDone = false;      // писк таймера запускается один раз

  function render(s) {
    const key = `${s.days}|${s.hours}|${s.minutes}|${s.seconds}|${s.party}|${s.nowH}:${s.nowM}:${s.nowS}|${s.year}`;
    const secChanged = s.seconds !== lastSec;
    lastSec = s.seconds;

    if (key !== lastKey) {
      lastKey = key;

      el.num.days.textContent = String(s.days);
      el.num.hours.textContent = NZ.pad(s.hours);
      el.num.minutes.textContent = NZ.pad(s.minutes);
      el.num.seconds.textContent = NZ.pad(s.seconds);

      el.lbl.days.textContent = NZ.plural(s.days, LABELS.days[0], LABELS.days[1], LABELS.days[2]);
      el.lbl.hours.textContent = NZ.plural(s.hours, LABELS.hours[0], LABELS.hours[1], LABELS.hours[2]);
      el.lbl.minutes.textContent = NZ.plural(s.minutes, LABELS.minutes[0], LABELS.minutes[1], LABELS.minutes[2]);
      el.lbl.seconds.textContent = NZ.plural(s.seconds, LABELS.seconds[0], LABELS.seconds[1], LABELS.seconds[2]);

      el.now.textContent = `Сейчас по UTC+10: ${NZ.pad(s.nowH)}:${NZ.pad(s.nowM)}:${NZ.pad(s.nowS)}`;
      el.year.textContent = s.party ? 'наступил ' + s.year : 'до ' + s.year + ' года';
      el.sr.textContent = `Осталось ${s.days} ${NZ.plural(s.days, 'день', 'дня', 'дней')} ` +
        `${s.hours} ${NZ.plural(s.hours, 'час', 'часа', 'часов')} ` +
        `${s.minutes} ${NZ.plural(s.minutes, 'минута', 'минуты', 'минут')}`;
    }

    if (secChanged && !s.party) {
      const n = el.num.seconds;
      n.classList.remove('is-tick');
      void n.offsetWidth;
      n.classList.add('is-tick');
      NZ.Audio.tick();
    }

    // последние 15 секунд: включаем писк таймера (файл сам ускоряется к нулю)
    if (!s.party && !countdownDone) {
      const left = s.days * 86400 + s.hours * 3600 + s.minutes * 60 + s.seconds;
      if (left <= 15) {
        countdownDone = true;
        NZ.Audio.countdown();
      }
    }

    NZ.Clock.update(s);

    if (s.party && !partyStarted) startParty(s.year);
    if (s.party) {
      const now = performance.now();
      if (now - lastSalvo > (reduced ? 2600 : 1500)) {
        lastSalvo = now;
        NZ.Salute.launch();
        if (Math.random() < 0.55) setTimeout(() => NZ.Salute.launch(), 280);
        NZ.Audio.salute();
      }
    }
  }

  function startParty(year) {
    partyStarted = true;
    stage.classList.add('is-party');
    el.title.textContent = 'С Новым годом!';
    el.greetYear.textContent = String(year);
    el.greet.classList.add('is-on');
    NZ.Salute.start();
    NZ.Audio.chime();
    NZ.Audio.duck(0.3, 6);              // музыка уходит под речь и салют
    NZ.Audio.say();                     // «речь в конце отсчёта»
    // снег осыпается со всех поверхностей
    NZ.Caps.shakeOff(0.9);
    NZ.Snow.gust(220);
    for (let i = 0; i < 3; i++) setTimeout(() => NZ.Salute.launch(), 220 * i);
    if (tg && tg.HapticFeedback) {
      try { tg.HapticFeedback.notificationOccurred('success'); } catch (e) {}
    }
  }


  /* камин: ставим так, чтобы пламя было видно под карточками */
  function layoutFire() {
    const art = document.querySelector('.fire__art');
    const cards = document.getElementById('cards');
    const boxEl = document.getElementById('box');
    if (!art || !cards || !boxEl) return;

    const st = stage.getBoundingClientRect();
    const c = cards.getBoundingClientRect();
    const b = boxEl.getBoundingClientRect();

    const targetY = (c.bottom - st.top) + st.height * 0.055;
    const w = Math.min(b.width * 1.95, st.width * 1.2);
    const s = w / 1024;                       // исходник 1024×1536, пламя на y≈952
    art.style.width = w + 'px';
    art.style.height = (1536 * s) + 'px';
    art.style.top = (targetY - 952 * s) + 'px';
  }

  /* ── цикл ──────────────────────────────────────────────── */
  let last = performance.now();
  let running = true;
  let frame = 0;

  function loop(now) {
    if (!running) return;
    const dtMs = now - last;
    const dt = Math.min(0.05, dtMs / 1000);
    last = now;
    frame++;

    render(NZ.getState());

    NZ.Snow.step(dt, now);
    NZ.Snow.draw(dt);

    if (frame % 2 === 0) NZ.Caps.sparkles(now);
    NZ.Caps.regrow(dt);
    NZ.Caps.melt(dt);

    NZ.Fire.step(dt, now);
    NZ.Fire.draw(now);

    if (NZ.Salute.active) {
      NZ.Salute.step(dt);
      NZ.Salute.draw(now);
    }

    requestAnimationFrame(loop);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
    } else {
      running = true;
      last = performance.now();
      NZ.Audio.resume();
      requestAnimationFrame(loop);
    }
  });

  /* ── раскладка ─────────────────────────────────────────── */
  let resizeTimer = null;
  function scheduleRelayout() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      NZ.Snow.resize();
      NZ.Caps.relayout();
      NZ.Fire.resize(stage);
      NZ.Salute.resize(stage);
      layoutFire();
    }, 140);
  }
  window.addEventListener('resize', scheduleRelayout);
  window.addEventListener('orientationchange', scheduleRelayout);
  if (window.ResizeObserver) new ResizeObserver(scheduleRelayout).observe(stage);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { NZ.Caps.relayout(); layoutFire(); });
  }
  layoutFire();

  requestAnimationFrame(loop);
})();
