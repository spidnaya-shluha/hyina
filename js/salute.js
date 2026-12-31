/* ──────────────────────────────────────────────────────────────
   salute.js — салют в полночь: ракеты, взрывы, искры с гравитацией
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};

  let cv, ctx, W = 0, H = 0, DPR = 1;
  let parts = [], rockets = [];
  let active = false;

  const rand = (a, b) => a + Math.random() * (b - a);

  function init(stage) {
    cv = document.getElementById('salute');
    if (!cv) return;
    DPR = Math.min(2, global.devicePixelRatio || 1);
    ctx = cv.getContext('2d');
    resize(stage);
  }

  function resize(stage) {
    const r = stage.getBoundingClientRect();
    W = r.width; H = r.height;
    if (!cv) return;
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
  }

  function launch(x) {
    if (!cv) return;
    const px = x != null ? x : rand(W * 0.12, W * 0.88);
    rockets.push({
      x: px,
      y: H * 0.92,
      vx: rand(-18, 18),
      vy: rand(-520, -400),
      target: rand(H * 0.18, H * 0.46),
      // палитра тёплая: золото, медь, бордо, топлёное молоко
      hue: Math.random() < 0.6 ? rand(34, 48) : (Math.random() < 0.55 ? rand(-8, 14) : rand(20, 34))
    });
  }

  function burst(x, y, hue) {
    const n = 80 + Math.floor(Math.random() * 70);
    const power = rand(150, 320);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = power * (0.35 + Math.random() * 0.75);
      parts.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.9,
        life: 0,
        max: rand(1.5, 2.9),
        size: rand(1.5, 3.4),
        hue: hue + rand(-16, 16),
        sat: rand(72, 100),
        li: rand(66, 88),
        tw: Math.random() * 6.283
      });
    }
    // яркая вспышка
    parts.push({ x, y, vx: 0, vy: 0, life: 0, max: 0.42, size: 34, hue, sat: 45, li: 94, flash: true, tw: 0 });
  }

  function step(dt) {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.vy += 340 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      // хвост
      parts.push({
        x: r.x, y: r.y, vx: rand(-8, 8), vy: rand(10, 40),
        life: 0, max: 0.45, size: rand(1, 2), hue: r.hue, sat: 90, li: 70, tw: 0
      });
      if (r.y <= r.target || r.vy > -40) {
        burst(r.x, r.y, r.hue);
        rockets.splice(i, 1);
      }
    }

    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      if (!p.flash) {
        p.vy += 175 * dt;
        const drag = Math.pow(0.42, dt);
        p.vx *= drag;
        p.vy *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  function draw(t) {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalCompositeOperation = 'lighter';

    for (const p of parts) {
      const k = 1 - p.life / p.max;
      let a = k * k;
      if (!p.flash) a *= 0.65 + 0.35 * Math.sin(t * 0.02 + p.tw * 4);
      if (a <= 0.01) continue;
      if (p.flash) {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.4);
        g.addColorStop(0, `hsla(${p.hue},${p.sat}%,${p.li}%,${a * 0.9})`);
        g.addColorStop(1, `hsla(${p.hue},${p.sat}%,${p.li}%,0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.4, 0, 6.283);
        ctx.fill();
      } else {
        const r = p.size * (0.55 + k * 0.85);
        ctx.fillStyle = `hsla(${p.hue},${p.sat}%,${p.li}%,${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, 6.283);
        ctx.fill();
        // шлейф
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 60) {
          ctx.strokeStyle = `hsla(${p.hue},${p.sat}%,${p.li}%,${a * 0.45})`;
          ctx.lineWidth = r * 0.9;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.016, p.y - p.vy * 0.016);
          ctx.stroke();
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  NZ.Salute = {
    init, resize, step, draw, launch,
    start() { active = true; if (cv) cv.classList.add('is-on'); },
    stop() { active = false; if (cv) cv.classList.remove('is-on'); parts.length = 0; rockets.length = 0; },
    get active() { return active; }
  };
})(window);
