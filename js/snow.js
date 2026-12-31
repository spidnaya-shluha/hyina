/* ──────────────────────────────────────────────────────────────
   snow.js — снегопад с собственной физикой.

   Три плана глубины (z = 0 — далеко, 1 — перед камерой). У каждой
   снежинки своя масса, сопротивляемость ветру, фаза качания и
   вращение. Силы: ветер (плавный шум), вертикальный порыв,
   турбулентность (грубый кёрл-шум), собственное покачивание.
   Курсор — источник возмущения: выталкивание, вихрь, увлечение
   потоком руки и порыв на резком движении. Сбитый со снежных
   шапок снег живёт в том же движке как отдельный класс частиц.

   Рисуем пачками: слой × тип × прозрачность. globalAlpha ставится
   один раз на пачку, поэтому ~1200 частиц стоят столько же
   вызовов состояния, сколько раньше 12.
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};

  let stage, backCv, frontCv, bctx, fctx;
  let W = 0, H = 0, DPR = 1;
  let parts = [];
  let clumps = [];
  let sprites = {};
  let groups = null;
  let reduced = false;

  const ALPHA_STEPS = [0.16, 0.3, 0.44, 0.58, 0.7, 0.82, 0.94];

  const pointer = {
    x: -999, y: -999, vx: 0, vy: 0, speed: 0, active: false
  };

  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  /* ── спрайты (один раз, дальше только drawImage) ───────── */
  function makeSprites() {
    const dpr = DPR;

    // точка для дальнего слоя
    const dot = document.createElement('canvas');
    dot.width = dot.height = Math.round(8 * dpr);
    let g = dot.getContext('2d');
    let rg = g.createRadialGradient(dot.width / 2, dot.height / 2, 0, dot.width / 2, dot.height / 2, dot.width / 2);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(.45, 'rgba(235,244,255,.85)');
    rg.addColorStop(1, 'rgba(200,220,245,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, dot.width, dot.height);

    // шестилучевая снежинка с веточками
    const flake = document.createElement('canvas');
    flake.width = flake.height = Math.round(48 * dpr);
    g = flake.getContext('2d');
    const c = flake.width / 2;
    g.translate(c, c);
    g.strokeStyle = 'rgba(255,255,255,.82)';
    g.lineCap = 'round';
    g.shadowColor = 'rgba(226,240,255,.55)';
    g.shadowBlur = 2.2 * dpr;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const r = c * 0.88;
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      g.stroke();
      for (const t of [0.45, 0.7]) {
        const bx = Math.cos(a) * r * t, by = Math.sin(a) * r * t;
        for (const s of [-1, 1]) {
          g.lineWidth = 1 * dpr;
          g.beginPath();
          g.moveTo(bx, by);
          g.lineTo(bx + Math.cos(a + s * 0.85) * r * 0.22, by + Math.sin(a + s * 0.85) * r * 0.22);
          g.stroke();
        }
      }
    }
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(255,255,255,.85)';
    g.beginPath();
    g.arc(0, 0, c * 0.1, 0, TAU);
    g.fill();

    // мягкий пух для ближнего слоя
    const puff = document.createElement('canvas');
    puff.width = puff.height = Math.round(64 * dpr);
    g = puff.getContext('2d');
    rg = g.createRadialGradient(puff.width / 2, puff.height / 2, 0, puff.width / 2, puff.height / 2, puff.width / 2);
    rg.addColorStop(0, 'rgba(255,255,255,.95)');
    rg.addColorStop(.35, 'rgba(238,246,255,.62)');
    rg.addColorStop(.72, 'rgba(214,230,250,.20)');
    rg.addColorStop(1, 'rgba(200,220,245,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, puff.width, puff.height);

    // комок сбитого снега / капля
    const clump = document.createElement('canvas');
    clump.width = clump.height = Math.round(16 * dpr);
    g = clump.getContext('2d');
    rg = g.createRadialGradient(clump.width / 2, clump.height / 2, 0, clump.width / 2, clump.height / 2, clump.width / 2);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(.5, 'rgba(240,247,255,.85)');
    rg.addColorStop(1, 'rgba(220,232,250,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, clump.width, clump.height);

    sprites = { dot, flake, puff, clump };
  }

  /* мягкая маска по горизонтали: над шкатулкой снега реже, у краёв — гуще */
  function spawnX() {
    for (let i = 0; i < 6; i++) {
      const x = Math.random() * W;
      const t = Math.abs(x / W - 0.5) * 2;
      if (Math.random() < 0.44 + 0.56 * Math.pow(t, 1.15)) return x;
    }
    return Math.random() * W;
  }

  /* ── создание частицы ──────────────────────────────────── */
  function makeParticle() {
    const z = Math.random();
    let kind, size, vz, alpha;

    if (z < 0.30) {
      kind = 'dot';
      size = rand(0.7, 1.7);
      vz = rand(12, 25);
      alpha = rand(0.26, 0.66);
    } else if (z < 0.72) {
      kind = 'flake';
      size = rand(4.5, 11.5);
      vz = rand(25, 50);
      alpha = rand(0.26, 0.72);
    } else {
      kind = 'puff';
      size = rand(8, 20);
      vz = rand(50, 95);
      alpha = rand(0.1, 0.27);
    }

    return {
      z, kind, size, alpha,
      x: spawnX(),
      y: Math.random() * H,
      vx: rand(-8, 8),
      vy: vz * 0.6,
      vz,
      rot: Math.random() * TAU,
      vrot: kind === 'flake' ? rand(-0.35, 0.35) : 0,
      fl: rand(0.7, 2.1),
      ph: Math.random() * TAU,
      flaAmp: rand(6, 22) * (0.4 + z),
      windK: 0.45 + z * 0.95,
      drag: kind === 'puff' ? 2.4 : 1.7
    };
  }

  function alphaBucket(a) {
    let best = 0, d = 9;
    for (let i = 0; i < ALPHA_STEPS.length; i++) {
      const dd = Math.abs(ALPHA_STEPS[i] - a);
      if (dd < d) { d = dd; best = i; }
    }
    return best;
  }

  function populate() {
    const mob = Math.min(1, W / 900);
    const k = 0.55 + 0.45 * mob;
    const dotN = Math.round((reduced ? 220 : 880) * k);
    const flakeN = Math.round((reduced ? 55 : 215) * (0.5 + 0.5 * mob));
    const puffN = Math.round((reduced ? 16 : 62) * (0.5 + 0.5 * mob));

    parts = [];
    for (let i = 0; i < dotN; i++) parts.push(makeParticle());
    for (let i = 0; i < flakeN; i++) {
      const p = makeParticle();
      p.z = rand(0.22, 0.6); p.kind = 'flake'; p.size = rand(4.5, 11.5); p.vz = rand(25, 50);
      p.alpha = rand(0.26, 0.72); p.vrot = rand(-0.35, 0.35);
      parts.push(p);
    }
    for (let i = 0; i < puffN; i++) {
      const p = makeParticle();
      p.z = rand(0.74, 1); p.kind = 'puff'; p.size = rand(8, 20); p.vz = rand(50, 95);
      p.alpha = rand(0.1, 0.27);
      parts.push(p);
    }
    buildGroups();
  }

  /* раскладываем частицы по пачкам: слой × тип × прозрачность */
  function buildGroups() {
    groups = {
      back: { dot: [], flake: [], puff: [] },
      front: { dot: [], flake: [], puff: [] }
    };
    for (const side of ['back', 'front']) {
      for (const kind of ['dot', 'flake', 'puff']) {
        groups[side][kind] = ALPHA_STEPS.map(() => []);
      }
    }
    for (const p of parts) {
      p.b = alphaBucket(p.alpha);
      groups[p.z >= 0.62 ? 'front' : 'back'][p.kind][p.b].push(p);
    }
  }

  /* ── поля ──────────────────────────────────────────────── */
  let gust = 0;

  function windX(t) {
    return 16 * Math.sin(t * 0.00031) +
           8 * Math.sin(t * 0.00079 + 1.7) +
           3.5 * Math.sin(t * 0.0019 + 0.4) +
           gust * Math.sin(t * 0.0023);
  }

  function turbulence(x, y, t) {
    return Math.sin(y * 0.012 + t * 0.8) * Math.cos(x * 0.009 - t * 0.55) * 9 +
           Math.sin((x + y) * 0.006 + t * 0.31) * 5;
  }

  /* ── шаг физики ────────────────────────────────────────── */
  function step(dt, tms) {
    const t = tms * 0.001;
    const w = windX(tms);
    gust *= Math.pow(0.12, dt);

    const pa = pointer.active;
    const px = pointer.x, py = pointer.y;
    const pspeed = Math.min(pointer.speed, 2600);
    const pvx = pointer.vx, pvy = pointer.vy;

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];

      const flutter = Math.sin(t * p.fl + p.ph) * p.flaAmp;
      const tvx = w * p.windK + flutter + turbulence(p.x, p.y, t) * (0.4 + p.z);
      const tvy = p.vz * (0.86 + 0.22 * Math.sin(t * 0.9 + p.ph * 1.7));

      p.vx += (tvx - p.vx) * p.drag * dt;
      p.vy += (tvy - p.vy) * (p.drag * 1.35) * dt;

      if (pa) {
        const dx = p.x - px;
        const dy = p.y - py;
        const R = 90 + 90 * p.z;
        const d2 = dx * dx + dy * dy;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 0.001;
          const f = 1 - d / R;
          const f2 = f * f;
          const dxn = dx / d, dyn = dy / d;
          const push = (40 + pspeed * 0.5) * (0.5 + p.z);
          p.vx += dxn * push * f2 * dt;
          p.vy += dyn * push * f2 * dt;
          const swirl = f * pspeed * 0.26 * (0.4 + p.z);
          p.vx += -dyn * swirl * dt;
          p.vy += dxn * swirl * dt;
          p.vx += pvx * f * 0.55 * dt * (0.5 + p.z);
          p.vy += pvy * f * 0.35 * dt * (0.5 + p.z);
          p.vrot += (Math.random() - 0.5) * f * 4 * dt;
        }
      }

      const vmax = 1400;
      if (p.vx > vmax) p.vx = vmax; else if (p.vx < -vmax) p.vx = -vmax;
      if (p.vy > vmax) p.vy = vmax; else if (p.vy < -vmax) p.vy = -vmax;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      const m = 40;
      if (p.y > H + m) { p.y = -m - Math.random() * 40; p.x = spawnX(); p.vx *= 0.2; p.vy = p.vz; }
      else if (p.y < -m * 2.5) { p.y = H + m; p.x = spawnX(); }
      if (p.x < -m) { p.x = W + m; p.y = Math.random() * H; }
      else if (p.x > W + m) { p.x = -m; p.y = Math.random() * H; }
    }

    // комья сбитого снега и капли
    for (let i = clumps.length - 1; i >= 0; i--) {
      const c = clumps[i];
      c.vy += (c.g || 900) * dt;
      c.vx += (w * 0.35 - c.vx) * 0.9 * dt;
      c.vy *= Math.pow(0.86, dt);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
      c.life -= dt;
      if (pointer.active) {
        const dx = c.x - pointer.x, dy = c.y - pointer.y;
        const d2 = dx * dx + dy * dy, R = 80;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1, f = 1 - d / R;
          c.vx += (dx / d) * pointer.speed * 0.7 * f * dt;
          c.vy += (dy / d) * pointer.speed * 0.7 * f * dt;
        }
      }
      if (c.life <= 0 || c.y > H + 60) clumps.splice(i, 1);
    }
  }

  /* ── отрисовка ─────────────────────────────────────────── */
  function draw() {
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, backCv.width, backCv.height);
    fctx.clearRect(0, 0, frontCv.width, frontCv.height);
    bctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    fctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    // холодный ореол вокруг курсора — снег «чувствует» руку
    if (pointer.active && pointer.speed > 4) {
      const a = Math.min(0.5, pointer.speed / 1800);
      const g = fctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 130);
      g.addColorStop(0, `rgba(186,214,255,${0.05 * a})`);
      g.addColorStop(1, 'rgba(150,190,240,0)');
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(pointer.x, pointer.y, 130, 0, TAU);
      fctx.fill();
    }

    if (!groups) return;

    for (const side of ['back', 'front']) {
      const g = side === 'front' ? fctx : bctx;
      const pack = groups[side];

      for (let bi = 0; bi < ALPHA_STEPS.length; bi++) {
        const list = pack.dot[bi];
        if (!list.length) continue;
        g.globalAlpha = ALPHA_STEPS[bi];
        const spr = sprites.dot;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const sz = p.size * 2.4;
          g.drawImage(spr, p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
      }

      for (let bi = 0; bi < ALPHA_STEPS.length; bi++) {
        const list = pack.flake[bi];
        if (!list.length) continue;
        g.globalAlpha = ALPHA_STEPS[bi];
        const spr = sprites.flake;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const sz = p.size;
          g.save();
          g.translate(p.x, p.y);
          g.rotate(p.rot);
          g.drawImage(spr, -sz / 2, -sz / 2, sz, sz);
          g.restore();
        }
      }

      for (let bi = 0; bi < ALPHA_STEPS.length; bi++) {
        const list = pack.puff[bi];
        if (!list.length) continue;
        g.globalAlpha = ALPHA_STEPS[bi];
        const spr = sprites.puff;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const sz = p.size;
          g.drawImage(spr, p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
      }
    }

    // комья и капли
    for (let i = 0; i < clumps.length; i++) {
      const c = clumps[i];
      fctx.globalAlpha = clamp(c.life / 0.9, 0, 1) * 0.95;
      const s = c.size;
      fctx.save();
      fctx.translate(c.x, c.y);
      fctx.rotate(c.rot);
      fctx.drawImage(sprites.clump, -s / 2, -s / 2, s, s * (c.water ? 1.15 : 0.85));
      fctx.restore();
    }

    bctx.globalAlpha = 1;
    fctx.globalAlpha = 1;
  }

  /* ── публичное API ─────────────────────────────────────── */
  const api = {
    init(stageEl, opts) {
      stage = stageEl;
      reduced = !!(opts && opts.reduced);
      backCv = document.getElementById('snowBack');
      frontCv = document.getElementById('snowFront');
      if (!backCv || !frontCv) return;
      DPR = Math.min(2, global.devicePixelRatio || 1);
      bctx = backCv.getContext('2d');
      fctx = frontCv.getContext('2d');
      makeSprites();
      this.resize();
    },

    resize() {
      if (!stage || !backCv) return;
      const r = stage.getBoundingClientRect();
      const nw = Math.max(1, Math.round(r.width));
      const nh = Math.max(1, Math.round(r.height));
      const sx = W ? nw / W : 1, sy = H ? nh / H : 1;

      W = nw; H = nh;
      [backCv, frontCv].forEach(cv => {
        cv.width = Math.round(W * DPR);
        cv.height = Math.round(H * DPR);
      });

      if (!parts.length) populate();
      else parts.forEach(p => { p.x *= sx; p.y *= sy; });
    },

    pointer(x, y, dt) {
      if (!pointer.active) {
        pointer.x = x; pointer.y = y; pointer.vx = pointer.vy = 0; pointer.speed = 0;
        pointer.active = true;
        return;
      }
      const vx = (x - pointer.x) / Math.max(dt, 0.001);
      const vy = (y - pointer.y) / Math.max(dt, 0.001);
      pointer.vx = pointer.vx * 0.55 + vx * 0.45;
      pointer.vy = pointer.vy * 0.55 + vy * 0.45;
      pointer.speed = Math.hypot(pointer.vx, pointer.vy);
      pointer.x = x; pointer.y = y;
      pointer.active = x > -50 && y > -50;
    },

    pointerOut() {
      pointer.active = false;
      pointer.speed = 0;
      pointer.vx = pointer.vy = 0;
    },

    gust(power) {
      gust += clamp(power, 0, 260);
    },

    /* снег, сбитый с поверхности (или капля растаявшего) */
    spawnClump(x, y, vx, vy, size, water) {
      if (clumps.length > 420) return;
      clumps.push({
        x, y, vx, vy,
        size: size * (water ? 1.5 : 2.2),
        rot: Math.random() * TAU,
        vrot: rand(-4, 4),
        life: water ? rand(0.5, 0.9) : rand(0.9, 2.1),
        g: water ? 1500 : 900,
        water: !!water
      });
    },

    step,
    draw,

    get count() { return parts.length + clumps.length; }
  };

  NZ.Snow = api;
})(window);
