/* ──────────────────────────────────────────────────────────────
   chain.js — цепочка от заводного кольца: звенья, чередующиеся
   плашмя и ребром, с бликом и собственной тенью на бархате
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};
  const NS = 'http://www.w3.org/2000/svg';

  // координаты в системе картинки шкатулки 1145×1374
  const D = 'M542 524 C590 450 668 434 732 476 C792 516 838 604 848 688 C858 772 842 858 806 930';

  const el = (name, attrs) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };

  function build() {
    const group = document.getElementById('chainGroup');
    if (!group) return;

    const defs = el('defs', {});
    const lg = el('linearGradient', { id: 'chainGold', x1: '0', y1: '0', x2: '0.6', y2: '1' });
    [['0%', '#4a3615'], ['18%', '#a8874a'], ['40%', '#e8d5a5'], ['58%', '#8f7136'], ['82%', '#d3b782'], ['100%', '#3d2c11']]
      .forEach(([o, c]) => lg.appendChild(el('stop', { offset: o, 'stop-color': c })));
    defs.appendChild(lg);
    group.appendChild(defs);

    // невидимый путь-направляющая
    const path = el('path', { d: D, fill: 'none', stroke: 'none' });
    group.appendChild(path);

    // мягкая тень цепочки на бархате
    group.appendChild(el('path', {
      d: D, fill: 'none', stroke: 'rgba(0,0,0,.5)', 'stroke-width': 4,
      transform: 'translate(3 5)', filter: 'blur(2px)', opacity: .55,
      style: 'filter:blur(2.5px)'
    }));

    const total = path.getTotalLength();
    const step = 12.6;
    let i = 0;

    for (let len = 6; len < total; len += step, i++) {
      const p = path.getPointAtLength(len);
      const p2 = path.getPointAtLength(Math.min(total, len + 1.5));
      const p0 = path.getPointAtLength(Math.max(0, len - 1.5));
      const ang = Math.atan2(p2.y - p0.y, p2.x - p0.x) * 180 / Math.PI;
      const flat = i % 2 === 0;

      // затухание на концах, чтобы цепочка «уходила» в бархат
      const t = len / total;
      const fade = Math.min(1, t * 7) * Math.min(1, (1 - t) * 9);

      const link = el('ellipse', {
        cx: p.x, cy: p.y,
        rx: flat ? 8.1 : 3.5,
        ry: flat ? 4.6 : 7.6,
        fill: 'none',
        stroke: 'url(#chainGold)',
        'stroke-width': flat ? 2.5 : 2.1,
        opacity: (0.55 + 0.45 * fade).toFixed(3),
        transform: `rotate(${(ang + (flat ? 0 : 6)).toFixed(1)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`
      });
      group.appendChild(link);

      // блик на каждом втором звене
      if (flat && i % 4 === 0) {
        group.appendChild(el('ellipse', {
          cx: p.x - 1.6, cy: p.y - 1.4, rx: 5.4, ry: 1.5,
          fill: 'rgba(255,248,224,.5)',
          transform: `rotate(${ang.toFixed(1)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`
        }));
      }
    }

  }

  NZ.Chain = { build };
})(window);
