/* ──────────────────────────────────────────────────────────────
   timer.js — один источник правды для карточек, стрелок и субциферблатов
   ────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';

  const NZ = global.NZ = global.NZ || {};

  const OFFSET = 10 * 3600e3;              // UTC+10
  const startedAt = Date.now();
  const q = new URLSearchParams(location.search);
  const forcedLeft = q.has('left') ? Math.max(0, Number(q.get('left')) || 0) : null;
  const frozen = q.has('freeze');

  NZ.TZ_OFFSET = OFFSET;

  /* остаток в секундах + углы для стрелок */
  function getState(now) {
    now = now == null ? Date.now() : now;

    const local = new Date(now + OFFSET);
    let left;      // секунды до полуночи
    let party;     // 1 января по UTC+10 — уже праздник

    if (forcedLeft !== null) {                       // режим проверки ?left=84177
      const spent = frozen ? 0 : (now - startedAt) / 1000;
      left = Math.max(0, forcedLeft - spent);
      party = left === 0;
    } else {
      const year = local.getUTCFullYear();
      const target = Date.UTC(year + 1, 0, 1) - OFFSET;
      left = (target - now) / 1000;
      party = local.getUTCMonth() === 0 && local.getUTCDate() === 1;
      if (left <= 0 && !party) {                     // страховка от рассинхрона
        const next = Date.UTC(year + 2, 0, 1) - OFFSET;
        left = Math.max(0, (next - now) / 1000);
      }
    }

    const days = Math.floor(left / 86400);
    const hours = Math.floor(left / 3600) % 24;
    const minutes = Math.floor(left / 60) % 60;
    const seconds = Math.floor(left) % 60;

    return {
      now,
      left,
      party,
      days, hours, minutes, seconds,
      year: (party && local.getUTCMonth() === 0 && local.getUTCDate() === 1)
        ? local.getUTCFullYear()
        : local.getUTCFullYear() + 1,
      nowH: local.getUTCHours(),
      nowM: local.getUTCMinutes(),
      nowS: local.getUTCSeconds(),
      /* стрелки идут против часовой: показывают ОСТАТОК */
      hourDeg: (left % 43200) / 120,
      minuteDeg: (left % 3600) / 10,
      /* не % 60 — иначе раз в минуту transition крутанёт стрелку на оборот */
      secondDeg: (Math.floor(left) % 86400) * 6,
      subHoursDeg: (left % 86400) / 240,
      subDaysDeg: (days % 31) * 360 / 31,
      subSecDeg: seconds * 6
    };
  }

  /* склонение: 1 день, 2 дня, 5 дней */
  const pluralRules = (global.Intl && Intl.PluralRules) ? new Intl.PluralRules('ru-RU') : null;
  function plural(n, one, few, many) {
    const c = pluralRules ? pluralRules.select(n) : (n % 10 === 1 && n % 100 !== 11 ? 'one' : 'few');
    if (c === 'one') return one;
    if (c === 'few') return few;
    return many;
  }
  NZ.plural = plural;

  function pad(n, len) {
    return String(n).padStart(len || 2, '0');
  }

  NZ.getState = getState;
  NZ.pad = pad;
  NZ.mode = { forcedLeft, frozen };
})(window);
