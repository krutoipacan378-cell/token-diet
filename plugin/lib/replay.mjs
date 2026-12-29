// Прогон подсказки по старым логам. Это ОЦЕНКА: считаем, что человек послушался.

/** Сколько токенов придётся прочитать заново в новом чате: худший и лучший случай. */
export const REREAD = [40000, 10000];

/** null, если подсказка в этом чате не сработала бы. Доллары: [осторожно, оптимистично]. */
export function replayHint(led) {
  if (led.hintAt < 0) return null;
  const first = led.reqs[led.hintAt];
  if (!first) return null;
  const after = led.reqs.filter((r) => r.i >= led.hintAt && r.epoch === first.epoch && !r.dup && r.c.rate);
  if (!after.length) return { net: [0, 0], requests: 0 };
  const gross = led.segs.reduce((n, s) => n + (s.kind === 'system' || s.kind === 'att' ? 0 : s.hint), 0);
  const r0 = after[0].c.rate;
  // Стартовый вес в новом чате записывается заново. Если кэш и так остыл, это не лишняя трата.
  const warm = after[0].c.tokens.read >= led.base;
  const restart = warm ? led.base * (r0.write - r0.read) : 0;
  const carry = after.slice(1).reduce((n, r) => n + r.c.rate.read, 0);
  return { gross, requests: after.length, net: REREAD.map((t) => gross - restart - t * (r0.write + carry)) };
}

export function summarizeReplay(a) {
  const rows = a.sessions.map((s) => {
    const m = s.threads.find((t) => !t.isSub), usd = s.threads.reduce((n, t) => n + t.usd, 0);
    return { usd, r: m?.replay, share: m?.replay ? m.replay.net.map((x) => x / usd) : [0, 0] };
  });
  const fired = rows.filter((x) => x.r);
  const tot = [0, 1].map((i) => fired.reduce((n, x) => n + x.r.net[i], 0) / (a.total || 1));
  const each = fired.map((x) => x.share[0]).sort((x, y) => x - y);
  return { sessions: rows.length, fired: fired.length, total: tot, worst: each[0] ?? 0, median: each[each.length >> 1] ?? 0, best: each.at(-1) ?? 0, losing: fired.filter((x) => x.r.net[0] < 0).length };
}

export function renderReplay(a) {
  const r = summarizeReplay(a), p = (x) => (x * 100).toFixed(1).replace('.', ',') + '%';
  return [
    `ОЦЕНКА по старым логам, не измерение. Крупных чатов: ${r.sessions}, подсказка сработала бы в ${r.fired}.`,
    `Если каждый раз послушаться: экономия от ${p(r.total[0])} до ${p(r.total[1])} всего расхода.`,
    `Разброс по чатам (осторожный счёт): худший ${p(r.worst)}, средний по порядку ${p(r.median)}, лучший ${p(r.best)}. В убыток: ${r.losing}.`,
    `Допущения: в новом чате надо заново прочитать ${REREAD[1] / 1000}–${REREAD[0] / 1000} тыс. токенов; экономия считается только до ближайшего автосжатия. Не послушались: экономия 0.`,
  ].join('\n');
}
