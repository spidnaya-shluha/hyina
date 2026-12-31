/* ──────────────────────────────────────────────────────────────
   fire.js — искры очага.

   Живые угольки: рождаются в пламени, поднимаются на тепловой тяге,
   качаются на восходящем потоке, гаснут. Быстрые искры тянут за
   собой светящийся след. Изредка из поленьев выбивает сноп искр.
   Слой аддитивный (screen), поэтому искра светится, а не «наклеена».
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};

  let cv, ctx, W = 0, H = 0, DPR = 1, sprite = null;
  let embers = [];
  let src = { x: 0, y: 0, w: 1 };
  let acc = 0, popAcc = 0, popTimer = 1.4;

  const rand = (a, b) => a + Math.random() * (b - a);

  function init(stage) {
    cv = document.createElement('canvas');
    cv.className = 'embers';
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;' +
      'z-index:24;mix-blend-mode:screen';
    stage.appendChild(cv);
    DPR = Math.min(2, global.devicePixelRatio || 1);
    ctx = cv.getContext('2d');

    // искра рисуется один раз в спрайт
    const S = Math.round(48 * DPR);
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = S;
    const g = sprite.getContext('2d');
    const rg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    rg.addColorStop(0, 'rgba(255,226,170,1)');
    rg.addColorStop(0.22, 'rgba(255,186,96,.85)');
    rg.addColorStop(0.52, 'rgba(255,132,40,.28)');
    rg.addColorStop(1, 'rgba(255,110,20,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, S, S);

    resize(stage);
  }

  function resize(stage) {
    const r = stage.getBoundingClientRect();
    W = r.width; H = r.height;
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);

    const glow = document.querySelector('.fire__glow');
    if (glow) {
      const g = glow.getBoundingClientRect();
      const st = stage.getBoundingClientRect();
      src = {
        x: g.left - st.left + g.width / 2,
        y: g.top - st.top + g.height * 0.54,
        w: g.width * 0.5
      };
    } else {
      src = { x: W / 2, y: H * 0.62, w: W * 0.12 };
    }
  }

  function spawn(n, power) {
    for (let i = 0; i < n; i++) {
      if (embers.length > 220) return;
      const big = Math.random() < 0.16;
      embers.push({
        x: src.x + (Math.random() - 0.5) * src.w,
        y: src.y + (Math.random() - 0.5) * src.w * 0.22,
        vx: (Math.random() - 0.5) * 16,
        vy: -(20 + Math.random() * 46) * (power || 1),
        r: big ? rand(1.8, 3.2) : rand(0.75, 1.75),
        life: 0,
        max: big ? rand(2.2, 3.6) : rand(1.3, 2.9),
        ph: Math.random() * 6.283,
        sway: rand(8, 26),
        streak: big || Math.random() < 0.3
      });
    }
  }

  function step(dt, t) {
    acc += dt;
    while (acc > 0.028) {
      acc -= 0.028;
      spawn(1, 1);
    }

    // редкие снопы искр из поленьев
    popTimer -= dt;
    if (popTimer <= 0) {
      popTimer = rand(1.1, 3.2);
      spawn(4 + Math.floor(Math.random() * 6), 1.5);
    }

    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.life += dt;
      e.vy -= 26 * dt;                                  // тяга вверх
      e.vx += Math.sin(t * 0.0022 + e.ph) * e.sway * dt;
      e.vx *= Math.pow(0.55, dt);
      e.vy *= Math.pow(0.92, dt);
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.life > e.max || e.y < -20) embers.splice(i, 1);
    }
  }

  function draw(t) {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.lineCap = 'round';

    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      const k = 1 - e.life / e.max;
      const flick = 0.6 + 0.4 * Math.sin(t * 0.019 + e.ph * 3.1);
      const a = k * k * flick;
      if (a < 0.02) continue;

      // след
      if (e.streak) {
        ctx.globalAlpha = a * 0.5;
        ctx.strokeStyle = 'rgba(255,150,60,.9)';
        ctx.lineWidth = Math.max(0.8, e.r * 0.75);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x - e.vx * 0.038, e.y - e.vy * 0.038);
        ctx.stroke();
      }

      const s = e.r * 15;
      ctx.globalAlpha = a;
      ctx.drawImage(sprite, e.x - s / 2, e.y - s / 2, s, s);

      // яркое ядро — иначе искра читается как мутное пятно
      ctx.globalAlpha = Math.min(1, a * 1.15);
      ctx.fillStyle = 'rgba(255,242,206,.95)';
      ctx.beginPath();
      ctx.arc(e.x, e.y, Math.max(0.5, e.r * 0.62), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  NZ.Fire = { init, resize, step, draw, burst: (p) => spawn(14, p || 1.8) };
})(window);
