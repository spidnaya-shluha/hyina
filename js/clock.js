/* ──────────────────────────────────────────────────────────────
   clock.js — корпус, циферблат, субциферблаты и стрелки (чистый SVG)
   Стрелки показывают ОСТАТОК, поэтому идут против часовой.
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};
  const NS = 'http://www.w3.org/2000/svg';

  const C = 100;          // центр в системе 200×200
  const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  const serif = "'EB Garamond', Georgia, 'Times New Roman', serif";

  const el = (name, attrs, text) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) if (attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  };

  /* ── циферблат ──────────────────────────────────────────── */
  function buildDial(svg) {
    svg.innerHTML = '';

    const defs = el('defs');

    // мягкий кремовый градиент со смещённым вверх-влево светом
    const g = el('radialGradient', { id: 'dialBg', cx: '36%', cy: '28%', r: '86%' });
    [
      ['0%',   '#fdf7e8'],
      ['22%',  '#f5e9cd'],
      ['52%',  '#eddfbb'],
      ['78%',  '#e0cba0'],
      ['92%',  '#cfb581'],
      ['100%', '#bfa068']
    ].forEach(([o, c]) => g.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(g);

    const subG = el('radialGradient', { id: 'subBg', cx: '40%', cy: '32%', r: '80%' });
    [['0%', '#f2e7cb'], ['70%', '#e8d8b4'], ['100%', '#dcc79b']]
      .forEach(([o, c]) => subG.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(subG);

    // зерно старой бумаги / латунного лака
    const grain = el('filter', { id: 'dialGrain', x: '0', y: '0', width: '100%', height: '100%' });
    grain.appendChild(el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.9', numOctaves: '3', stitchTiles: 'stitch', result: 'n' }));
    grain.appendChild(el('feColorMatrix', { in: 'n', type: 'saturate', values: '0' }));
    defs.appendChild(grain);

    // винтажная патина у края
    const patina = el('radialGradient', { id: 'patina', cx: '50%', cy: '50%', r: '52%' });
    [['0%', 'rgba(90,64,26,0)'], ['64%', 'rgba(90,64,26,0)'], ['88%', 'rgba(84,58,22,.20)'], ['100%', 'rgba(70,46,14,.55)']]
      .forEach(([o, c]) => patina.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(patina);

    svg.appendChild(defs);

    // основа
    svg.appendChild(el('circle', { cx: C, cy: C, r: 100, fill: 'url(#dialBg)' }));

    // тонкие концентрические линии гильоширования
    for (let i = 0; i < 5; i++) {
      svg.appendChild(el('circle', {
        cx: C, cy: C, r: 96.5 - i * 1.15, fill: 'none',
        stroke: i % 2 ? 'rgba(120,92,48,.10)' : 'rgba(255,252,240,.22)', 'stroke-width': .55
      }));
    }

    // минутная шкала
    const track = el('g');
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      const a = (i / 60) * Math.PI * 2;
      const r1 = major ? 88.6 : 93.2;
      const r2 = 96.4;
      track.appendChild(el('line', {
        x1: C + Math.sin(a) * r1, y1: C - Math.cos(a) * r1,
        x2: C + Math.sin(a) * r2, y2: C - Math.cos(a) * r2,
        stroke: major ? 'rgba(52,40,22,.78)' : 'rgba(60,46,26,.5)',
        'stroke-width': major ? 1.5 : .7,
        'stroke-linecap': 'round'
      }));
    }
    svg.appendChild(track);

    // римские цифры
    const nums = el('g', { 'font-family': serif, 'font-weight': '600', 'text-anchor': 'middle', fill: '#2a2216' });
    ROMAN.forEach((n, i) => {
      const a = (i / 12) * Math.PI * 2;
      const r = 74.5;
      const x = C + Math.sin(a) * r;
      const y = C - Math.cos(a) * r;
      const t = el('text', { x, y, 'font-size': n.length > 2 ? 10.6 : 13.2, dy: '0.35em', 'letter-spacing': n.length > 1 ? '.2' : '0', opacity: '.94' }, n);
      nums.appendChild(t);
    });
    svg.appendChild(nums);

    // надписи
    const brand = el('g', { 'text-anchor': 'middle', 'font-family': serif, fill: '#453722' });
    brand.appendChild(el('text', { x: C, y: 110.4, 'font-size': 6.3, 'letter-spacing': '2.2', 'font-weight': '600', opacity: '.55' }, 'CHRONOGRAPH'));
    brand.appendChild(el('text', { x: C, y: 117.4, 'font-size': 3.6, 'letter-spacing': '.8', opacity: '.42' }, 'UTC +10 · ПОЛНОЧЬ'));
    svg.appendChild(brand);

    // субциферблаты: дни (12), часы (8), секунды (4)
    const subs = [
      { key: 'days',    angle: 0,   label: 'ДНЕЙ',   ticks: 7 },
      { key: 'hours',   angle: 240, label: 'ЧАСОВ',  ticks: 6 },
      { key: 'seconds', angle: 120, label: 'СЕКУНД', ticks: 6 }
    ];
    subs.forEach(s => {
      const a = s.angle * Math.PI / 180;
      const dist = 49.5;
      const cx = C + Math.sin(a) * dist;
      const cy = C - Math.cos(a) * dist;
      const R = 16.4;
      const grp = el('g', { 'data-sub': s.key });

      grp.appendChild(el('circle', { cx, cy, r: R + 0.8, fill: 'rgba(120,95,52,.18)' }));
      grp.appendChild(el('circle', { cx, cy, r: R, fill: 'url(#subBg)', stroke: 'rgba(96,72,34,.62)', 'stroke-width': .9 }));
      grp.appendChild(el('circle', { cx, cy, r: R - .9, fill: 'none', stroke: 'rgba(255,252,240,.35)', 'stroke-width': .5 }));

      for (let i = 0; i < s.ticks; i++) {
        const ta = (i / s.ticks) * Math.PI * 2;
        grp.appendChild(el('line', {
          x1: cx + Math.sin(ta) * (R - 3.4), y1: cy - Math.cos(ta) * (R - 3.4),
          x2: cx + Math.sin(ta) * (R - 1.3), y2: cy - Math.cos(ta) * (R - 1.3),
          stroke: 'rgba(56,44,24,.55)', 'stroke-width': .7, 'stroke-linecap': 'round'
        }));
      }

      // стрелка субциферблата
      const hand = el('line', {
        x1: cx, y1: cy, x2: cx, y2: cy - (R - 3.2),
        stroke: '#4a3a20', 'stroke-width': 1.25, 'stroke-linecap': 'round',
        'data-hand': s.key
      });
      grp.appendChild(hand);
      grp.appendChild(el('circle', { cx, cy, r: 1.5, fill: '#6a5127' }));

      grp.appendChild(el('text', {
        x: cx, y: cy + R - 4.6, 'text-anchor': 'middle', 'font-family': serif,
        'font-size': 3.6, 'letter-spacing': '.55', fill: 'rgba(66,52,28,.78)'
      }, s.label));

      svg.appendChild(grp);
    });

    // иней по ободу: короткие ледяные иглы, центр остаётся чистым
    const frostG = el('g', { stroke: 'rgba(240,250,255,.72)', 'stroke-width': .9, 'stroke-linecap': 'round', fill: 'none' });
    const rnd = (function (a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })(20270101);
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2;
      const r0 = 92 + rnd() * 5;
      const len = 2 + rnd() * 5;
      const x0 = C + Math.sin(a) * r0, y0 = C - Math.cos(a) * r0;
      const x1 = C + Math.sin(a) * (r0 - len), y1 = C - Math.cos(a) * (r0 - len);
      frostG.appendChild(el('line', { x1: x0, y1: y0, x2: x1, y2: y1, opacity: (0.25 + rnd() * 0.5).toFixed(2) }));
      // короткая ледяная веточка от кончика иглы — под углом, не к центру
      if (rnd() > 0.55) {
        const side = rnd() > 0.5 ? 1 : -1;
        const bang = 1.8 + rnd() * 2.4;
        const ba = a + side * (0.7 + rnd() * 0.5);
        frostG.appendChild(el('line', {
          x1, y1,
          x2: x1 + Math.sin(ba) * bang, y2: y1 - Math.cos(ba) * bang,
          opacity: '.34'
        }));
      }
    }
    svg.appendChild(frostG);

    // тёмная канавка у обода — циферблат «уходит» под металл
    svg.appendChild(el('circle', { cx: C, cy: C, r: 99, fill: 'none', stroke: 'rgba(38,26,10,.85)', 'stroke-width': 2.6 }));
    svg.appendChild(el('circle', { cx: C, cy: C, r: 96.6, fill: 'none', stroke: 'rgba(255,250,232,.22)', 'stroke-width': .9 }));
    // патина и зерно
    svg.appendChild(el('circle', { cx: C, cy: C, r: 100, fill: 'url(#patina)' }));
    svg.appendChild(el('rect', {
      x: 0, y: 0, width: 200, height: 200, filter: 'url(#dialGrain)',
      opacity: .085, style: 'mix-blend-mode:multiply', 'clip-path': 'circle(100px at 100px 100px)'
    }));
  }

  /* ── стрелки ────────────────────────────────────────────── */
  function buildHands(svg) {
    svg.innerHTML = '';

    const defs = el('defs');
    const hg = el('linearGradient', { id: 'handGrad', x1: '0', y1: '0', x2: '1', y2: '0' });
    [['0%', '#141009'], ['34%', '#3b3323'], ['62%', '#241c10'], ['100%', '#0d0a05']]
      .forEach(([o, c]) => hg.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(hg);

    const sg = el('linearGradient', { id: 'secGrad', gradientUnits: 'userSpaceOnUse', x1: '97.6', y1: '0', x2: '102.4', y2: '0' });
    [['0%', '#8c1f18'], ['40%', '#d8412f'], ['70%', '#b52a20'], ['100%', '#7a1a14']]
      .forEach(([o, c]) => sg.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(sg);

    const cg = el('radialGradient', { id: 'capGrad', cx: '34%', cy: '26%', r: '78%' });
    [['0%', '#f6e7bd'], ['45%', '#c9a45c'], ['100%', '#7c5f2b']]
      .forEach(([o, c]) => cg.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(cg);
    svg.appendChild(defs);

    // часовая — 0.52R, копьевидная
    const hour = el('g', { class: 'hand hand--hour' });
    hour.appendChild(el('path', {
      d: 'M100 46 L104 99.4 L100 106.5 L96 99.4 Z',
      fill: 'url(#handGrad)', stroke: 'rgba(255,246,224,.22)', 'stroke-width': .35
    }));
    svg.appendChild(hour);

    // минутная — 0.82R
    const min = el('g', { class: 'hand hand--min' });
    min.appendChild(el('path', {
      d: 'M100 16.5 L103.4 99.2 L100 107 L96.6 99.2 Z',
      fill: 'url(#handGrad)', stroke: 'rgba(255,246,224,.2)', 'stroke-width': .3
    }));
    svg.appendChild(min);

    // секундная — тонкая красная с противовесом
    const sec = el('g', { class: 'hand hand--sec' });
    sec.appendChild(el('line', {
      x1: 100, y1: 111.5, x2: 100, y2: 11.5,
      stroke: 'url(#secGrad)', 'stroke-width': 2.1, 'stroke-linecap': 'round'
    }));
    sec.appendChild(el('circle', { cx: 100, cy: 111.5, r: 3.1, fill: '#b52a20', stroke: 'rgba(255,190,170,.35)', 'stroke-width': .4 }));
    svg.appendChild(sec);

    // латунная шайба в центре
    svg.appendChild(el('circle', { cx: 100, cy: 100, r: 4.3, fill: 'url(#capGrad)', stroke: 'rgba(60,44,18,.55)', 'stroke-width': .5 }));
    svg.appendChild(el('circle', { cx: 99, cy: 99, r: 1.5, fill: 'rgba(255,250,232,.75)' }));

    return { hour, min, sec };
  }

  const api = {
    hands: null,
    subHands: null,
    _lastSec: null,

    init() {
      const dial = document.getElementById('dial');
      const hands = document.getElementById('hands');
      if (!dial || !hands) return;
      buildDial(dial);
      api.hands = buildHands(hands);
      api.subHands = {
        days: dial.querySelector('[data-hand="days"]'),
        hours: dial.querySelector('[data-hand="hours"]'),
        seconds: dial.querySelector('[data-hand="seconds"]')
      };
    },

    update(s) {
      if (!api.hands) return;
      const { hour, min, sec } = api.hands;
      const deg = v => `rotate(${v.toFixed(2)}deg)`;

      hour.style.transform = deg(-s.hourDeg);
      min.style.transform = deg(-s.minuteDeg);
      sec.style.transform = deg(-s.secondDeg);

      const setSub = (node, d, angle0) => {
        if (node) node.setAttribute('transform', `rotate(${(-d).toFixed(2)} 0 0)`);
      };
      // субциферблаты: стрелка задаётся вокруг собственной оси вставки
      const subs = api.subHands;
      if (subs.days) subs.days.setAttribute('transform', rotateAbout(subs.days, -s.subDaysDeg));
      if (subs.hours) subs.hours.setAttribute('transform', rotateAbout(subs.hours, -s.subHoursDeg));
      if (subs.seconds) subs.seconds.setAttribute('transform', rotateAbout(subs.seconds, -s.subSecDeg));
    }
  };

  function rotateAbout(node, deg) {
    const x = +node.getAttribute('x1');
    const y = +node.getAttribute('y1');
    return `rotate(${deg.toFixed(2)} ${x} ${y})`;
  }

  NZ.Clock = api;
})(window);
