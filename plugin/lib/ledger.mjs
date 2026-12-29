// Раскладывает фактическую стоимость каждого запроса по кускам контекста.
// Размер куска берётся из прироста usage между соседними запросами (это реальные токены),
// а длина текста нужна только чтобы поделить прирост между кусками одного шага.
import { costOf } from './prices.mjs';

/** Насколько чат должен вырасти сверх стартового веса, чтобы /clear окупился. */
export const HINT_GROWTH = 60000;

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/** Токенов на символ в этом чате: замеряется по шагам, где пришёл только текст. */
export function measureRatio(events) {
  const r = [];
  let prev = null, chars = 0, clean = true;
  for (const e of events) {
    if (e.k === 'add') { if (e.img || e.kind === 'att') clean = false; else chars += e.chars; }
    else if (e.k === 'reset') clean = false;
    else if (e.k === 'req') {
      const p = costOf(e.model, e.usage).prompt;
      const grown = prev ? p - prev.p - prev.out : 0;
      if (prev && clean && chars > 2000 && grown > 0) r.push(grown / chars);
      prev = { p, out: e.usage.output_tokens || 0 }; chars = 0; clean = true;
    }
  }
  const m = median(r);
  return { ratio: m > 0.05 && m < 2 ? m : 0.35, samples: r.length };
}

/**
 * @returns {{reqs, segs, totals}} segs: куски контекста с полем usd (сколько стоило их
 * принести и возить во всех следующих запросах).
 */
export function buildLedger(events, { seen = new Set(), ratio } = {}) {
  ratio ??= measureRatio(events).ratio;
  const all = [], reqs = [];
  const totals = { usd: { input: 0, write: 0, read: 0, output: 0 }, tokens: { input: 0, write: 0, read: 0, output: 0 }, unpriced: 0, requests: 0, duplicates: 0 };
  let live = [], pending = [], prev = null, base = 0, reset = false, epoch = 0, task = 0, sure = 0, turn = 0, hintAt = -1;
  const place = (e, from, tokens) => {
    const s = { ...e, from, tokens, usd: 0, old: 0, oldSure: 0, hint: 0, epoch, task, sure, turn, born: reqs.length };
    live.push(s); all.push(s);
    return from + tokens;
  };
  for (const e of events) {
    if (e.k === 'reset') { reset = true; pending = []; continue; } // непосланное ушло в пересказ
    if (e.k === 'human') { turn++; if (turn > 1) { e.idle = prev ? e.t - prev.t : 0; 
      if (e.next || e.idle > 36e5) sure = turn;
      if (sure === turn || e.chars >= 300) {
        task = turn;
        if (hintAt < 0 && prev && prev.P - base >= HINT_GROWTH) hintAt = reqs.length;
      }
    } continue; }
    if (e.k === 'add') { pending.push(e); continue; }
    if (e.k !== 'req') continue;
    const c = costOf(e.model, e.usage), P = c.prompt;
    if (!P) continue;
    const want = pending.map((x) => x.img || x.chars * ratio), sum = want.reduce((a, b) => a + b, 0);
    let pos;
    if (!prev || reset || P < prev.P * 0.7) {
      if (prev) epoch++;
      live = [];
      if (!prev) base = Math.max(0, P - sum);
      const b = Math.min(base, P);
      pos = place({ k: 'add', kind: 'system', again: !!prev }, 0, b);
    } else {
      pos = prev.P;
      // Ответ модели остаётся в контексте; часть рассуждений может быть выброшена.
      const grown = P - prev.P;
      const kept = Math.max(0, Math.min(prev.out, grown - sum * 0.8));
      if (grown < 0) { // контекст чуть ужался: режем хвост
        pos = Math.max(0, P - sum);
        live = live.filter((s) => s.from < pos);
        for (const s of live) if (s.from + s.tokens > pos) s.tokens = pos - s.from;
      } else if (kept) pos = place({ k: 'add', kind: 'output' }, pos, kept);
    }
    const room = P - pos, scale = sum ? Math.min(room / sum, 2) : 0;
    pending.forEach((x, i) => { pos = place(x, pos, want[i] * scale); });
    if (P - pos > 1) place({ k: 'add', kind: 'unknown' }, pos, P - pos);
    pending = []; reset = false;

    const dup = seen.has(e.id);
    seen.add(e.id);
    const R = c.tokens.read, W = c.tokens.write;
    if (dup) totals.duplicates++;
    else {
      totals.requests++;
      for (const k in totals.tokens) totals.tokens[k] += c.tokens[k];
      if (c.usd) for (const k in totals.usd) totals.usd[k] += c.usd[k]; else totals.unpriced++;
      if (c.rate) for (const s of live) {
        const a = s.from, z = s.from + s.tokens;
        const rd = Math.max(0, Math.min(z, R) - a);
        const wr = Math.max(0, Math.min(z, R + W) - Math.max(a, R));
        const inp = Math.max(0, z - Math.max(a, R + W));
        const usd = rd * c.rate.read + wr * c.rate.write + inp * c.rate.input;
        s.usd += usd;
        if (task > s.task) s.old += usd; // цена провоза уже после начала новой задачи
        if (sure > s.sure) s.oldSure += usd;
        if (hintAt >= 0 && s.born < hintAt) s.hint += usd;
      }
    }
    const req = { e, c, P, dup, epoch, task, turn, i: reqs.length, prev, first: !prev || epoch !== prev.epoch };
    reqs.push(req);
    prev = { P, out: c.tokens.output, t: e.t, model: e.model, epoch, w1h: c.w1h, effort: e.effort, version: e.version, W, R };
  }
  return { reqs, segs: all, totals, ratio };
}
