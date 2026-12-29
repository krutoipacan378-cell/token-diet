import { listSessions, requestIds, parseThread } from './transcript.mjs';
import { buildLedger, measureRatio } from './ledger.mjs';
import { replayHint } from './replay.mjs';
import { analyzeThread, mergeLeaks, startParts } from './leaks.mjs';

/** Крупная сессия: от minRequests уникальных ответов модели вместе с сабагентами. */
export async function runAudit({ root, count = 10, minRequests = 100, exclude = [], onProgress } = {}) {
  const seen = new Set(), sessions = [], taken = new Set();
  for (const s of listSessions(root)) {
    if (sessions.length >= count) break;
    if (exclude.includes(s.id)) continue;
    const ids = new Set();
    for (const f of [s.file, ...s.subs]) for (const id of await requestIds(f)) if (!taken.has(id)) ids.add(id);
    // Ответвление чата копирует старую переписку: считаем только новые для нас ответы.
    if (ids.size < minRequests) continue;
    sessions.push(s);
    for (const id of ids) taken.add(id);
  }
  const res = [];
  for (const s of sessions.reverse()) { // старые первыми: дубль из ответвлённой сессии достаётся копии
    const one = async (file, isSub) => {
      const ev = await parseThread(file);
      const m = measureRatio(ev);
      const led = buildLedger(ev, { seen, ratio: m.ratio });
      const usd = Object.values(led.totals.usd).reduce((a, b) => a + b, 0);
      return {
        isSub, totals: led.totals, usd, leaks: analyzeThread(led, isSub), start0: startParts(led), replay: isSub ? null : replayHint(led), samples: m.samples, ratio: m.ratio,
        maxContext: Math.max(0, ...led.reqs.map((r) => r.P)), startContext: led.reqs[0]?.P || 0,
        humans: ev.filter((e) => e.k === 'human').length, resets: ev.filter((e) => e.k === 'reset').length,
        // Что сабагент вернул наверх, видно только как его последний ответ.
        returned: isSub ? led.reqs.at(-1)?.c.tokens.output || 0 : 0,
        absorbed: isSub ? led.segs.filter((x) => x.kind === 'tool').reduce((a, x) => a + x.tokens, 0) : 0,
        start: led.reqs[0]?.e.t, end: led.reqs.at(-1)?.e.t,
      };
    };
    const threads = [await one(s.file, false)];
    for (const f of s.subs) threads.push(await one(f, true));
    res.push({ id: s.id, threads });
    onProgress?.(res.length, sessions.length);
  }
  const threads = res.flatMap((r) => r.threads), main = threads.filter((t) => !t.isSub), subs = threads.filter((t) => t.isSub && t.totals.requests);
  const totals = { usd: {}, tokens: {}, requests: 0, duplicates: 0, unpriced: 0 };
  for (const t of threads) {
    for (const g of ['usd', 'tokens']) for (const k in t.totals[g]) totals[g][k] = (totals[g][k] || 0) + t.totals[g][k];
    for (const k of ['requests', 'duplicates', 'unpriced']) totals[k] += t.totals[k];
  }
  const total = threads.reduce((a, t) => a + t.usd, 0);
  return {
    sessions: res, total, totals, leaks: mergeLeaks(threads.map((t) => t.leaks)),
    mainLeaks: mergeLeaks(main.map((t) => t.leaks)),
    subs: { count: subs.length, usd: subs.reduce((a, t) => a + t.usd, 0), returned: subs.reduce((a, t) => a + t.returned, 0), absorbed: subs.reduce((a, t) => a + t.absorbed, 0) },
    humans: main.reduce((a, t) => a + t.humans, 0), resets: main.reduce((a, t) => a + t.resets, 0),
    startContext: main.map((t) => t.startContext), maxContext: main.map((t) => t.maxContext),
    minRequests, found: sessions.length, wanted: count,
    startParts: main.map((t) => t.start0),
  };
}
