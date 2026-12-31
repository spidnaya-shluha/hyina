/* ──────────────────────────────────────────────────────────────
   caps.js — снежные шапки на поверхностях.
   Каждая шапка — «сугроб» по контуру грани: 2–3 октавы шума,
   свисающие капли, голубоватые ямки, искры. Шапку можно стереть
   рукой: под курсором снег выбивается, летит вниз и вновь
   нарастает через полминуты.
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};
  const CELL = 6;                      // размер ячейки карты плотности, px

  let stageEl, canvas, ctx, sparkCanvas, sctx;
  let W = 0, H = 0, DPR = 1;
  let caps = [];
  let baseStable = null, baseMelt = null, bsctx, bmctx;   // эталонные слои
  let meltMask = null;                                 // маска таяния (снизу вверх, пятнами)
  let meltAcc = 0, dripAcc = 0, meltT = 0, meltDone = false, meltWarm = 0;
  const MELT_TAU = 3.6;                                        // постоянная таяния, с
  let box = { x: 0, y: 0 };            // смещение канваса в координатах сцены
  let regrowAcc = 0, quiet = 0;
  let rngSeed = 20270101;

  /* ── детерминированный шум ──────────────────────────────── */
  function mulberry(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function noiseFn(seed) {
    const s = seed * 1.37;
    return x =>
      Math.sin(x * 0.052 + s) * 0.46 +
      Math.sin(x * 0.131 + s * 2.1) * 0.26 +
      Math.sin(x * 0.0431 + s * 3.7) * 0.16 +
      Math.sin(x * 0.41 + s * 5.3) * 0.08 +
      Math.sin(x * 0.93 + s * 7.1) * 0.04;
  }

  /* контур шапки: крупный, без игл */
  function contourFn(seed) {
    const s = seed * 1.37;
    return x =>
      Math.sin(x * 0.038 + s) * 0.5 +
      Math.sin(x * 0.093 + s * 2.1) * 0.31 +
      Math.sin(x * 0.0271 + s * 3.7) * 0.19;
  }

  /* крупинки снега: одна текстура на все шапки */
  let snowTex = null;
  function getSnowTex() {
    if (snowTex) return snowTex;
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rand = mulberry(9001);
    for (let i = 0; i < 900; i++) {
      const x = rand() * S, y = rand() * S, r = 0.4 + rand() * 1.3;
      g.fillStyle = rand() > 0.42 ? 'rgba(255,255,255,.85)' : 'rgba(96,126,172,.5)';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    snowTex = c;
    return c;
  }

  /* ── построение полигонов ───────────────────────────────── */
  function ridge(o) {
    const { x0, x1, y, thick, seed } = o;
    const humpK = o.hump != null ? o.hump : 0.34;      // общий «горб» сугроба
    const waveK = o.wave != null ? o.wave : 0.26;      // зернистость верхнего края
    const lobeK = o.lobe != null ? o.lobe : 1;         // свисающие лопасти
    const n = noiseFn(seed);
    const ct = contourFn(seed);
    const rand = mulberry(Math.round(seed * 1000));
    const len = x1 - x0;
    const steps = Math.max(14, Math.round(len / 3));

    // «капли» — гауссовы лопасти, впаянные в нижний контур
    const lobes = [];
    const drips = 2 + Math.floor(rand() * 3);
    for (let i = 0; i < drips; i++) {
      lobes.push({
        x: x0 + len * (0.1 + rand() * 0.8),
        w: thick * (0.45 + rand() * 0.75),
        h: thick * (0.2 + rand() * 0.55) * lobeK
      });
    }

    const top = [], bot = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + len * t;
      const taper = 0.3 + 0.7 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.5);
      const hump = Math.sin(Math.PI * t) * thick * humpK;
      const wave = ct(x) * 0.78 + ct(x * 1.9 + 17) * 0.22;
      const yTop = y - hump + wave * thick * waveK * taper;

      let extra = 0;
      for (const L of lobes) {
        const dx = (x - L.x) / L.w;
        extra += L.h * Math.exp(-dx * dx);
      }
      const h = thick * taper *
        (0.5 + 0.36 * (0.5 + 0.5 * ct(x * 0.9 + 9)) + 0.14 * (0.5 + 0.5 * ct(x * 0.21 + seed))) +
        extra * taper + 0.7;

      top.push([x, yTop]);
      bot.push([x, yTop + h]);
    }
    return { top, bot, rand, seed, melt: !!o.melt };
  }

  /* шапка по верхней дуге круга (обод часов) */
  function arcCap(o) {
    const { cx, cy, r, a0, a1, thick, seed } = o;
    const n = noiseFn(seed);
    const ct = contourFn(seed);
    const rand = mulberry(Math.round(seed * 1000));
    const steps = 56;

    // лопасти вдоль дуги — чтобы это был не ровный ободок, а налипший снег
    const lobes = [];
    const cnt = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < cnt; i++) {
      lobes.push({ t: 0.08 + rand() * 0.84, w: 0.06 + rand() * 0.12, h: 0.35 + rand() * 0.9 });
    }

    const top = [], bot = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = (a0 + (a1 - a0) * t) * Math.PI / 180;
      const taper = 0.1 + 0.9 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.34);

      let extra = 0;
      for (const L of lobes) {
        const d = (t - L.t) / L.w;
        extra += L.h * Math.exp(-d * d);
      }

      // наружу снег свешивается за обод неровным краем
      const spill = (0.006 + 0.026 * Math.max(0, ct(t * 30) * 0.6 + 0.4) + extra * 0.012) * taper;
      // внутрь — ложится на металл обода, не заходя на циферблат
      const inward = thick * taper * (0.55 + 0.45 * (0.5 + 0.5 * ct(t * 21 + 5))) + thick * extra * taper * 0.35;

      const rrO = r * (1 + spill);
      const rrI = r - Math.min(inward, thick * 1.05);

      top.push([cx + Math.sin(a) * rrO, cy - Math.cos(a) * rrO]);
      bot.push([cx + Math.sin(a) * rrI, cy - Math.cos(a) * rrI]);
    }
    return { top, bot, rand, seed };
  }

  /* ── отрисовка одной шапки в контекст ───────────────────── */
  function pathOf(cap) {
    const p = new Path2D();
    const { top, bot } = cap;
    p.moveTo(top[0][0], top[0][1]);
    for (let i = 1; i < top.length; i++) p.lineTo(top[i][0], top[i][1]);
    for (let i = bot.length - 1; i >= 0; i--) p.lineTo(bot[i][0], bot[i][1]);
    p.closePath();
    return p;
  }

  function paintCap(g, cap) {
    const path = pathOf(cap);
    cap.path = path;

    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (const [x, y] of cap.top) { if (y < minY) minY = y; if (x < minX) minX = x; if (x > maxX) maxX = x; }
    for (const [, y] of cap.bot) { if (y > maxY) maxY = y; }
    const h = Math.max(4, maxY - minY);
    const w = Math.max(4, maxX - minX);

    // 0. снег светится — мягкий ореол вокруг
    g.save();
    g.fillStyle = 'rgba(226,238,255,.1)';
    if ('filter' in g) g.filter = `blur(${Math.max(2, h * 0.3)}px)`;
    g.fill(path);
    g.restore();

    // 1. тень на поверхности под снегом (у тающих — еле заметная:
    //    при растворении тёмная подложка давала грязно-серую полосу)
    g.save();
    g.translate(0, Math.max(1.2, h * 0.14));
    g.fillStyle = cap.melt ? 'rgba(22,16,10,.2)' : 'rgba(6,9,16,.45)';
    if ('filter' in g) g.filter = `blur(${Math.max(1.4, h * 0.2)}px)`;
    g.fill(path);
    g.restore();

    // 2. тело сугроба — чуть размытый край, чтобы не было аппликации
    g.save();
    if ('filter' in g) g.filter = 'blur(0.45px)';
    const lg = g.createLinearGradient(0, minY, 0, minY + h);
    lg.addColorStop(0, '#ffffff');
    lg.addColorStop(0.26, '#f7fbff');
    lg.addColorStop(0.58, '#e6eefb');
    lg.addColorStop(0.82, '#d2dff2');
    lg.addColorStop(1, '#bccfe8');
    g.fillStyle = lg;
    g.fill(path);
    g.restore();

    // 3. объём
    g.save();
    g.clip(path);
    const rand = cap.rand;

    // верхняя подсветка от «неба»
    const hl = g.createLinearGradient(0, minY - h * 0.1, 0, minY + h * 0.7);
    hl.addColorStop(0, 'rgba(255,255,255,.55)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl;
    g.fillRect(minX - 4, minY - h, w + 8, h * 1.8);

    // холодные ямки
    const dents = 3 + Math.floor(rand() * 4);
    for (let i = 0; i < dents; i++) {
      const t = 0.1 + rand() * 0.8;
      const i0 = Math.min(cap.top.length - 1, Math.round(t * (cap.top.length - 1)));
      const x = cap.top[i0][0] + (rand() - 0.5) * h;
      const cy = cap.top[i0][1] + h * (0.3 + rand() * 0.5);
      const rad = h * (0.35 + rand() * 0.7);
      const rg = g.createRadialGradient(x, cy, 0, x, cy, rad);
      rg.addColorStop(0, 'rgba(138,163,203,.30)');
      rg.addColorStop(0.5, 'rgba(158,180,216,.12)');
      rg.addColorStop(1, 'rgba(170,190,222,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, cy, rad, 0, Math.PI * 2);
      g.fill();
    }

    // крупинки
    const tex = getSnowTex();
    const pat = g.createPattern(tex, 'repeat');
    if (pat) {
      g.globalAlpha = 0.3;
      g.fillStyle = pat;
      g.fillRect(minX - 4, minY - h, w + 8, h * 2);
      g.globalAlpha = 1;
    }

    // тёплый отсвет очага снизу (кроме тающих — они далеко от огня)
    if (!cap.melt) {
      const warm = g.createLinearGradient(0, minY + h * 0.15, 0, maxY + 2);
      warm.addColorStop(0, 'rgba(255,176,98,0)');
      warm.addColorStop(0.65, 'rgba(255,166,88,.07)');
      warm.addColorStop(1, 'rgba(255,146,66,.16)');
      g.fillStyle = warm;
      g.fillRect(minX - 4, minY - h, w + 8, h * 2);
    }

    // тень у нижней кромки
    const sh = g.createLinearGradient(0, maxY - h * 0.55, 0, maxY + 1);
    sh.addColorStop(0, 'rgba(120,146,186,0)');
    sh.addColorStop(1, 'rgba(96,124,168,.5)');
    g.fillStyle = sh;
    g.fillRect(minX - 4, maxY - h * 0.6, w + 8, h);
    g.restore();

    // 4. контуры: сверху почти белый, снизу холодный
    g.beginPath();
    g.moveTo(cap.top[0][0], cap.top[0][1]);
    for (let i = 1; i < cap.top.length; i++) g.lineTo(cap.top[i][0], cap.top[i][1]);
    g.strokeStyle = 'rgba(255,255,255,.42)';
    g.lineWidth = 0.9;
    g.lineJoin = 'round';
    g.stroke();

    g.beginPath();
    g.moveTo(cap.bot[0][0], cap.bot[0][1]);
    for (let i = 1; i < cap.bot.length; i++) g.lineTo(cap.bot[i][0], cap.bot[i][1]);
    g.strokeStyle = 'rgba(128,152,192,.32)';
    g.lineWidth = 1.1;
    g.stroke();

    // 5. искры — координаты для мерцающего слоя
    if (!cap.sparkles) {
      cap.sparkles = [];
      const count = Math.max(3, Math.round((cap.top.length * h) / 300));
      for (let i = 0; i < count; i++) {
        const i0 = Math.floor(rand() * cap.top.length);
        const f = 0.2 + rand() * 0.55;
        cap.sparkles.push({
          x: cap.top[i0][0],
          y: cap.top[i0][1] + (cap.bot[i0][1] - cap.top[i0][1]) * f,
          s: 2 + rand() * 2.4,
          ph: rand() * 6.28,
          sp: 0.7 + rand() * 1.6
        });
      }
    }
  }

  /* маска таяния: снизу снег уходит раньше, плюс пятнистость,
     чтобы силуэт распадался на куски, а не просто бледнел */
  function meltNoiseTex() {
    const S = 176;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rand = mulberry(7331);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, S, S);
    // крупные проталины — снег распадается кусками, а не бледнеет целиком
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 130; i++) {
      const x = rand() * S, y = rand() * S, r = 5 + rand() * 22;
      g.globalAlpha = 0.55 + rand() * 0.45;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // заливка по краям плитки, чтобы швов не было
    g.globalAlpha = 0.7;
    g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(S, S, 26, 0, Math.PI * 2); g.fill();
    // плотные островки, которые держатся до конца
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 0.75;
    g.fillStyle = '#fff';
    for (let i = 0; i < 70; i++) {
      const x = rand() * S, y = rand() * S, r = 4 + rand() * 14;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    return c;
  }

  function buildMeltMask() {
    const melts = caps.filter(c => c.melt);
    if (!melts.length || !canvas) { meltMask = null; return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of melts) {
      x0 = Math.min(x0, c.bx0); x1 = Math.max(x1, c.bx1);
      y0 = Math.min(y0, c.by0); y1 = Math.max(y1, c.by1);
    }
    const m = document.createElement('canvas');
    m.width = canvas.width; m.height = canvas.height;
    const g = m.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, -box.x * DPR, -box.y * DPR);

    const grd = g.createLinearGradient(0, y0, 0, y1);
    grd.addColorStop(0, 'rgba(0,0,0,.14)');
    grd.addColorStop(0.5, 'rgba(0,0,0,.55)');
    grd.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = grd;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);

    const pat = g.createPattern(meltNoiseTex(), 'repeat');
    if (pat) {
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = pat;
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.globalCompositeOperation = 'source-over';
    }
    meltMask = m;
    meltT = 0;
    meltDone = false;
  }

  /* ── карта плотности для стирания ───────────────────────── */
  function makeField(cap) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of cap.top) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (const [x, y] of cap.bot) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    cap.bx0 = x0; cap.bx1 = x1; cap.by0 = y0; cap.by1 = y1;
    cap.cols = Math.max(1, Math.ceil((x1 - x0) / CELL) + 1);
    cap.rows = Math.max(1, Math.ceil((y1 - y0) / CELL) + 1);
    cap.field = new Float32Array(cap.cols * cap.rows).fill(1);
    cap.erodedAt = 0;
  }

  const cellAt = (cap, x, y) => {
    const c = Math.round((x - cap.bx0) / CELL);
    const r = Math.round((y - cap.by0) / CELL);
    if (c < 0 || r < 0 || c >= cap.cols || r >= cap.rows) return -1;
    return r * cap.cols + c;
  };

  /* ── сборка шапок по фактической раскладке ──────────────── */
  function layout() {
    const rect = el => el.getBoundingClientRect();
    const st = rect(stageEl);
    const boxEl = document.getElementById('box');
    const watchEl = document.getElementById('watch');
    if (!boxEl || !watchEl) return;

    const b = rect(boxEl), w = rect(watchEl);
    caps = [];

    // 1) верхняя кромка крышки (крышка в перспективе уже основания)
    caps.push(ridge({
      x0: b.left - st.left + b.width * 0.163,
      x1: b.left - st.left + b.width * 0.837,
      y: b.top - st.top + b.height * 0.026,
      thick: Math.max(8, b.width * 0.052),
      seed: 3.1,
      hump: 0.2, wave: 0.42, lobe: 0.45
    }));

    // 2) снег на стекле часов не рисуем: на маленьком диаметре любая
    //    дуга читается как белый ободок. Иней на ободе живёт в SVG-циферблате.
    // 3) карточки
    document.querySelectorAll('.card').forEach((c, i) => {
      const r = rect(c);
      caps.push(ridge({
        x0: r.left - st.left + r.width * 0.105,
        x1: r.left - st.left + r.width * 0.895,
        y: r.top - st.top + r.height * 0.05,
        thick: Math.max(5, r.height * 0.19),
        hump: 0.4, wave: 0.3, lobe: 0.8,
        seed: 11 + i * 5.3,
        melt: true
      }));
    });

    caps.forEach(makeField);

    // границы канваса = объединение шапок
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    caps.forEach(c => {
      x0 = Math.min(x0, c.bx0); x1 = Math.max(x1, c.bx1);
      y0 = Math.min(y0, c.by0); y1 = Math.max(y1, c.by1);
    });
    const pad = 26;
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;

    box = { x: x0, y: y0 };
    W = x1 - x0; H = y1 - y0;

    canvas.style.cssText = `position:absolute;left:${x0}px;top:${y0}px;width:${W}px;height:${H}px;pointer-events:none;z-index:20;display:block`;
    sparkCanvas.style.cssText = `position:absolute;left:${x0}px;top:${y0}px;width:${W}px;height:${H}px;pointer-events:none;z-index:21;display:block`;

    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    sparkCanvas.width = canvas.width;
    sparkCanvas.height = canvas.height;

    ctx = canvas.getContext('2d');
    sctx = sparkCanvas.getContext('2d');

    // эталонные слои: постоянный (крышка) и тающий (карточки)
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = canvas.width;
      c.height = canvas.height;
      const g = c.getContext('2d');
      g.setTransform(DPR, 0, 0, DPR, -x0 * DPR, -y0 * DPR);
      return g;
    };
    bsctx = mk();
    bmctx = mk();
    caps.forEach(c => paintCap(c.melt ? bmctx : bsctx, c));
    baseStable = bsctx.canvas;
    baseMelt = bmctx.canvas;
    buildMeltMask();

    redraw();
  }

  function redraw() {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(baseStable, 0, 0);
    ctx.drawImage(baseMelt, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, -box.x * DPR, -box.y * DPR);
  }

  /* ── стирание снега ─────────────────────────────────────── */
  let lastX = null, lastY = null;

  function brush(px, py, vx, vy, dt) {
    const speed = Math.hypot(vx, vy);
    if (px == null || speed < 35) { lastX = lastY = null; return; }
    if (lastX == null) { lastX = px; lastY = py; return; }

    let carved = 0;
    const R = Math.min(64, 15 + speed * 0.03);

    for (const cap of caps) {
      if (px < cap.bx0 - R || px > cap.bx1 + R || py < cap.by0 - R || py > cap.by1 + R) continue;

      // плотность: гасим ячейки
      const c0 = Math.max(0, Math.floor((Math.min(px, lastX) - R - cap.bx0) / CELL));
      const c1 = Math.min(cap.cols - 1, Math.ceil((Math.max(px, lastX) + R - cap.bx0) / CELL));
      const r0 = Math.max(0, Math.floor((Math.min(py, lastY) - R - cap.by0) / CELL));
      const r1 = Math.min(cap.rows - 1, Math.ceil((Math.max(py, lastY) + R - cap.by0) / CELL));

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const idx = r * cap.cols + c;
          if (cap.field[idx] <= 0) continue;
          const cx = cap.bx0 + c * CELL;
          const cy = cap.by0 + r * CELL;
          const d = Math.hypot(cx - px, cy - py);
          if (d > R) continue;
          const k = (1 - d / R) * Math.min(1, speed / 520) * dt * 9;
          const before = cap.field[idx];
          cap.field[idx] = Math.max(0, before - k);
          carved += before - cap.field[idx];
        }
      }
    }

    if (carved > 0.02 && ctx) {
      // визуальная борозда вдоль движения руки
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      const a = Math.min(0.95, 0.18 + speed / 1100);
      const grd = ctx.createLinearGradient(lastX, lastY, px, py);
      grd.addColorStop(0, `rgba(0,0,0,${a * 0.65})`);
      grd.addColorStop(0.5, `rgba(0,0,0,${a})`);
      grd.addColorStop(1, `rgba(0,0,0,${a * 0.85})`);
      ctx.strokeStyle = grd;
      ctx.lineWidth = Math.min(58, 12 + R * 0.9);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.restore();

      // сбитый снег летит вниз
      const n = Math.min(6, Math.max(1, Math.round(carved * 7)));
      const Snow = NZ.Snow;
      if (Snow && Snow.spawnClump) {
        for (let i = 0; i < n; i++) {
          const t = Math.random();
          Snow.spawnClump(
            lastX + (px - lastX) * t + (Math.random() - 0.5) * R * 0.8,
            lastY + (py - lastY) * t + (Math.random() - 0.5) * R * 0.5,
            vx * (0.18 + Math.random() * 0.3),
            vy * (0.12 + Math.random() * 0.25) - 20 - Math.random() * 40,
            1.4 + Math.random() * 3.4
          );
        }
      }
      quiet = 0;
    } else {
      quiet += dt;
    }

    lastX = px; lastY = py;
  }

  function endStroke() { lastX = lastY = null; }

  /* снег нарастает заново, когда его не трогают */
  function regrow(dt) {
    if (!ctx || !baseStable) return;
    quiet += dt;
    if (quiet < 1.6) return;
    regrowAcc += dt;
    if (regrowAcc < 0.16) return;
    const step = regrowAcc; regrowAcc = 0;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.min(0.1, step * 0.055);
    ctx.drawImage(baseStable, 0, 0);
    ctx.restore();
  }

  /* ── таяние: снег на карточках уходит, капает вода ──────── */
  function melt(dt) {
    if (!ctx || !baseMelt) return;
    const melts = caps.filter(c => c.melt);
    if (!melts.length) return;

    let alive = 0;
    for (const c of melts) {
      for (let i = 0; i < c.field.length; i++) alive += c.field[i];
    }
    if (alive < 0.4) {
      // остатки силуэта убираем разом, чтобы не оставлять серую тень
      if (!meltDone) {
        meltDone = true;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const c of melts) {
          x0 = Math.min(x0, c.bx0); x1 = Math.max(x1, c.bx1);
          y0 = Math.min(y0, c.by0); y1 = Math.max(y1, c.by1);
        }
        ctx.save();
        ctx.setTransform(DPR, 0, 0, DPR, -box.x * DPR, -box.y * DPR);
        ctx.clearRect(x0 - 6, y0 - 6, (x1 - x0) + 12, (y1 - y0) + 12);
        ctx.restore();
      }
      return;
    }

    meltAcc += dt;
    if (meltAcc < 0.1) return;
    const stepT = meltAcc; meltAcc = 0;

    // первые секунды шапки лежат целыми — таять начинают на глазах у зрителя
    meltWarm += stepT;
    if (meltWarm < 5) return;

    // таяние: снизу сильнее, силуэт распадается пятнами
    if (meltMask) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = Math.min(0.6, stepT / MELT_TAU);
      ctx.drawImage(meltMask, 0, 0);
      ctx.restore();
    }
    meltT += stepT;

    if (meltT > 13 && !meltDone) {
      meltDone = true;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of melts) {
        x0 = Math.min(x0, c.bx0); x1 = Math.max(x1, c.bx1);
        y0 = Math.min(y0, c.by0); y1 = Math.max(y1, c.by1);
      }
      ctx.save();
      ctx.setTransform(DPR, 0, 0, DPR, -box.x * DPR, -box.y * DPR);
      ctx.clearRect(x0 - 6, y0 - 6, (x1 - x0) + 12, (y1 - y0) + 12);
      ctx.restore();
      for (const c of melts) c.field.fill(0);
      return;
    }

    // плотность тоже падает — искры гаснут вместе со снегом
    const k = Math.exp(-stepT / (MELT_TAU * 1.6));
    for (const c of melts) {
      for (let i = 0; i < c.field.length; i++) c.field[i] *= k;
      c.erodedAt = 1;
    }

    // редкие капли с нижней кромки
    dripAcc += stepT;
    if (dripAcc > 0.28 && NZ.Snow) {
      dripAcc = 0;
      const c = melts[(Math.random() * melts.length) | 0];
      if (c && c.bot) {
        const i0 = Math.floor(Math.random() * c.bot.length);
        const [x, y] = c.bot[i0];
        NZ.Snow.spawnClump(x, y, (Math.random() - 0.5) * 30, 40 + Math.random() * 50, 0.7 + Math.random() * 1.1, true);
      }
    }
  }

  /* ── мерцающие искры ────────────────────────────────────── */
  function sparkles(t) {
    if (!sctx) return;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, sparkCanvas.width, sparkCanvas.height);
    sctx.setTransform(DPR, 0, 0, DPR, -box.x * DPR, -box.y * DPR);
    sctx.lineCap = 'round';

    for (const cap of caps) {
      if (!cap.sparkles) continue;
      for (const s of cap.sparkles) {
        const idx = cellAt(cap, s.x, s.y);
        const dens = idx < 0 ? 1 : cap.field[idx];
        if (dens < 0.45) continue;
        const tw = Math.sin(t * 0.0016 * s.sp + s.ph);
        const a = Math.max(0, tw);
        if (a < 0.06) continue;
        const r = s.s * (0.55 + a * 0.65);
        sctx.globalAlpha = a * 0.9 * dens;
        sctx.strokeStyle = 'rgba(255,255,255,.95)';
        sctx.lineWidth = 0.9;
        sctx.beginPath();
        sctx.moveTo(s.x - r, s.y); sctx.lineTo(s.x + r, s.y);
        sctx.moveTo(s.x, s.y - r); sctx.lineTo(s.x, s.y + r);
        sctx.stroke();
        sctx.fillStyle = 'rgba(220,238,255,.9)';
        sctx.beginPath();
        sctx.arc(s.x, s.y, r * 0.28, 0, Math.PI * 2);
        sctx.fill();
      }
    }
    sctx.globalAlpha = 1;
  }

  /* ── морозные узоры по углам ────────────────────────────── */
  function frostPattern() {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rand = mulberry(4711);

    g.translate(0, 0);
    g.strokeStyle = 'rgba(226,240,255,.85)';
    g.lineCap = 'round';

    function fern(x, y, ang, len, depth, w) {
      if (depth <= 0 || len < 4) return;
      const x1 = x + Math.cos(ang) * len;
      const y1 = y + Math.sin(ang) * len;
      g.lineWidth = w;
      g.globalAlpha = 0.16 + 0.32 * (depth / 4);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x1, y1);
      g.stroke();

      const branches = 2 + Math.floor(rand() * 2);
      for (let i = 1; i <= branches; i++) {
        const t = i / (branches + 1);
        const bx = x + (x1 - x) * t;
        const by = y + (y1 - y) * t;
        const spread = (0.55 + rand() * 0.35) * (1 - t * 0.25);
        const l2 = len * (0.5 - t * 0.16) * (0.7 + rand() * 0.5);
        fern(bx, by, ang - spread, l2, depth - 1, w * 0.72);
        fern(bx, by, ang + spread, l2, depth - 1, w * 0.72);
      }
      // кристаллики на стволе
      if (depth === 2 && rand() > 0.55) {
        g.globalAlpha = 0.5;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x1 + Math.cos(ang + 1.9) * 8, y1 + Math.sin(ang + 1.9) * 8);
        g.moveTo(x1, y1);
        g.lineTo(x1 + Math.cos(ang - 1.9) * 8, y1 + Math.sin(ang - 1.9) * 8);
        g.stroke();
      }
    }

    // пучок «папоротников» из левого верхнего угла
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 0.62 + 0.08;
      fern(0, 0, a, S * (0.24 + rand() * 0.24), 4, 2.4);
    }
    // второй, поменьше — вдоль верхней кромки
    for (let i = 0; i < 4; i++) {
      const a = 0.25 + i * 0.16;
      fern(S * 0.06, 0, a, S * (0.14 + rand() * 0.12), 3, 1.5);
    }

    // мягкая морозная дымка
    const fog = g.createRadialGradient(0, 0, 0, 0, 0, S * 0.62);
    fog.addColorStop(0, 'rgba(190,215,250,.30)');
    fog.addColorStop(0.45, 'rgba(160,190,235,.10)');
    fog.addColorStop(1, 'rgba(140,170,220,0)');
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = fog;
    g.fillRect(0, 0, S, S);

    return c.toDataURL('image/png');
  }

  function applyFrost() {
    const url = frostPattern();
    document.querySelectorAll('.frost i').forEach((n, i) => {
      n.style.backgroundImage = `url(${url})`;
      n.style.opacity = [0.55, 0.42, 0.3, 0.62][i] || 0.45;
    });
  }

  /* ── API ────────────────────────────────────────────────── */
  NZ.Caps = {
    init(stage) {
      stageEl = stage;
      canvas = document.getElementById('capsLayer');
      if (!canvas) return;
      DPR = Math.min(2, global.devicePixelRatio || 1);

      // отдельный слой для мерцающих искр
      sparkCanvas = document.createElement('canvas');
      sparkCanvas.className = 'caps caps--spark';
      sparkCanvas.style.cssText = 'position:absolute;pointer-events:none;z-index:21';
      stage.appendChild(sparkCanvas);

      ctx = canvas.getContext('2d');
      sctx = sparkCanvas.getContext('2d');

      applyFrost();
      layout();
    },


    /* встряхивание: снег осыпается сразу со всех поверхностей */
    shakeOff(power) {
      if (!ctx) return;
      power = Math.max(0.15, Math.min(1, power || 0.5));
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      for (const cap of caps) {
        // с пустой (растаявшей) шапки снег не сбивается
        let dens = 0;
        for (let i = 0; i < cap.field.length; i++) dens += cap.field[i];
        if (dens < cap.field.length * 0.05) continue;
        const n = Math.round(26 + 46 * power);
        for (let i = 0; i < n; i++) {
          const ci = Math.floor(Math.random() * cap.top.length);
          const t = Math.random();
          const x = cap.top[ci][0];
          const y = cap.top[ci][1] + (cap.bot[ci][1] - cap.top[ci][1]) * t;
          ctx.globalAlpha = 0.3 + Math.random() * 0.55;
          ctx.beginPath();
          ctx.arc(x, y, 2.5 + Math.random() * 9 * power, 0, Math.PI * 2);
          ctx.fill();
          const idx = cellAt(cap, x, y);
          if (idx >= 0) cap.field[idx] = Math.max(0, cap.field[idx] - (0.25 + power * 0.6));
          if (Math.random() < 0.5 && NZ.Snow) {
            NZ.Snow.spawnClump(x, cap.top[ci][1], (Math.random() - .5) * 190, -50 - Math.random() * 110, 1.4 + Math.random() * 3);
          }
        }
      }
      ctx.restore();
      quiet = 0;
    },

    relayout() { layout(); },
    brush,
    endStroke,
    regrow,
    melt,
    sparkles,
    clearAll() {
      caps.forEach(c => c.field.fill(0));
      redraw();
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
      }
      quiet = 99;
    },
    regrowNow() { redraw(); },
    get caps() { return caps; }
  };
})(window);
