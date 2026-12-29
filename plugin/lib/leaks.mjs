// Десять гипотез об утечках. Каждая считает доллары по кускам из ledger.
import { dataKind, isProjectDoc } from './classify.mjs';

const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const readish = (s) => s.kind === 'tool' && s.file && (s.tool === 'Read' || s.shellFile);
/** Доля куска сверх лимита в символах: столько сняла бы обрезка. */
const over = (s, keep) => (s.chars > keep ? s.usd * (1 - keep / s.chars) : 0);

export function analyzeThread(led, isSub) {
  const { segs, reqs } = led, L = {};
  const add = (k, usd, n = 1, extra = {}) => {
    L[k] ??= { usd: 0, n: 0 };
    L[k].usd += usd; L[k].n += n;
    for (const x in extra) L[k][x] = (L[k][x] || 0) + extra[x];
  };

  // 1. Старый контекст, который возили после начала новой задачи.
  if (!isSub) for (const s of segs) if (s.kind !== 'system' && s.kind !== 'att') {
    if (s.old) add('multitask', s.old);
    if (s.oldSure) add('multitaskSure', s.oldSure);
    if (s.hint) add('hintCarry', s.hint);
  }
  // 2. Тот же файл/диапазон или та же команда с тем же ответом, пока первый ответ ещё в контексте.
  const seen = new Map(), files = new Map();
  for (const s of segs) {
    if (s.kind !== 'tool' || s.err) continue;
    const isRead = readish(s);
    if (isRead) {
      const f = `${s.file}|${s.offset}|${s.limit}`.toLowerCase();
      const old = files.get(f);
      add('reads', s.usd);
      if (old) add(old.epoch === s.epoch ? (old.hash === s.hash ? 'reread' : 'rereadChanged') : 'rereadAfterCompact', s.usd);
      files.set(f, s);
    } else if (s.cmdHash && s.chars > 1000) {
      const old = seen.get(s.cmdHash);
      if (old && old.epoch === s.epoch && old.hash === s.hash) add('recommand', s.usd);
      seen.set(s.cmdHash, s);
    }
  }
  // 2б. Тот же текст любым способом (Read, cat, sed): сколько строк уже лежало в контексте.
  let known = new Set(), ep = 0;
  for (const s of segs) {
    if (s.kind !== 'tool' || !s.marks) continue;
    if (s.epoch !== ep) { known = new Set(); ep = s.epoch; }
    const all = sum(s.marks, (m) => m[1]), again = sum(s.marks, (m) => (known.has(m[0]) ? m[1] : 0));
    if (all > 500 && again) {
      add('repeatText', (s.usd * again) / all);
      if (again / all > 0.9) add('repeatFull', s.usd);
    }
    for (const m of s.marks) known.add(m[0]);
  }
  for (const s of segs) {
    if (s.viewData && !s.err) { add('data', s.usd * s.viewData); add('dataSaved', over(s, 8000) * s.viewData, s.chars > 8000 ? 1 : 0); }
    if (s.viewDocs) { add('docs', s.usd * s.viewDocs); if (s.chars > 8000) add('docsBig', s.usd * s.viewDocs); }
    if (s.family === 'просмотр файлов') add(`view:${Math.min(s.viewFiles, 5)}files`, s.usd);
    if (readish(s)) {
      const kind = dataKind(s.file);
      if (kind && !s.viewData) { add('data', s.usd); add('dataSaved', s.whole ? over(s, 8000) : 0, s.whole && s.chars > 8000 ? 1 : 0); } // 3
      if (isProjectDoc(s.file) && !s.viewDocs) { add('docs', s.usd); if (s.chars > 8000) add('docsBig', s.usd); } // 4
      if (!kind && s.whole && Math.max(s.total, s.lines) >= 1000) add('bigfile', s.usd); // 5
    }
    if (s.kind === 'tool' && s.cmd) { // 8
      add('testout', s.usd);
      add(s.err ? 'testoutFail' : 'testoutOk', over(s, 4000), s.chars > 4000 ? 1 : 0);
    }
    if (s.kind === 'tool' && s.cmd == null && s.cmdHash) {
      add('shellOther', s.usd); add(`shell:${s.family}`, s.usd);
      for (const k of [4000, 8000, 12000, 16000]) add(`shellOver${k}`, over(s, k), s.chars > k ? 1 : 0);
    }
    if (s.kind === 'image') { add('images', s.usd); add(`img:${s.tool}`, s.usd); }
  }
  // 7. Кэш должен был сработать, но префикс записали заново.
  for (const r of reqs) {
    if (r.dup || r.first || !r.prev || !r.c.rate) continue;
    const lost = Math.min(r.prev.P, r.P) - r.c.tokens.read;
    if (lost < Math.max(5000, r.prev.P * 0.2)) continue;
    const usd = lost * (r.c.rate.write - r.c.rate.read), gap = r.e.t - r.prev.t;
    const ttl = r.prev.w1h ? 36e5 : 3e5;
    const why = r.e.model !== r.prev.model ? 'cacheModel' : gap > ttl ? 'cachePause'
      : r.e.version !== r.prev.version ? 'cacheVersion' : r.e.effort !== r.prev.effort ? 'cacheEffort' : 'cacheOther';
    add('cache', usd); add(why, usd);
  }
  for (const r of reqs) if (r.first && r.epoch > 0 && !r.dup && r.c.usd) add('compact', r.c.usd.write);
  // 9. Правка → упавшая проверка → правка того же файла. Считаем со второго провала подряд.
  let fails = 0, lastEdited = new Set();
  const outcome = new Map();
  for (const s of segs) if (s.kind === 'tool' && s.cmd) outcome.set(s.born, s.bad ? 'bad' : 'ok');
  for (const r of reqs) {
    if (r.dup || !r.c.usd) continue;
    const o = outcome.get(r.i); // результат, который пришёл в этом запросе
    if (o === 'ok') { fails = 0; lastEdited = new Set(); }
    if (o === 'bad') fails++;
    if (fails >= 2 && lastEdited.size) add('loops', r.c.total);
    for (const t of r.e.tools) if (/^(Edit|Write|MultiEdit)$/.test(t.tool)) lastEdited.add(t.file);
  }
  // 10. Постоянный вес.
  for (const s of segs) {
    if (s.kind === 'system') add('baseSystem', s.usd);
    if (s.kind === 'att') {
      const name = { skill_listing: 'baseSkills', agent_listing_delta: 'baseAgents', mcp_instructions_delta: 'baseMcp', deferred_tools_delta: 'baseTools', instructions: 'baseClaudeMd', hook_additional_context: 'baseHooks' }[s.att] || 'baseOther';
      add(name, s.usd, 1, { tokens: s.tokens });
      if (s.plugins) {
        const tot = sum(Object.values(s.plugins), (x) => x) || 1;
        for (const p in s.plugins) add(`plugin:${p}`, (s.usd * s.plugins[p]) / tot, 1, { tokens: (s.tokens * s.plugins[p]) / tot });
      }
    }
  }
  // Куда ушёл вывод модели и сколько стоит возить её же старые ответы.
  for (const r of reqs) {
    if (r.dup || !r.c.usd) continue;
    const out = r.c.tokens.output, think = Math.min(out, r.e.usage.output_tokens_details?.thinking_tokens || 0);
    add('outThinking', think * r.c.rate.output);
    const tot = sum(r.e.out, (x) => x.chars) || 1;
    for (const x of r.e.out) add('out:' + (x.tool.startsWith('mcp__') ? 'MCP' : x.tool), ((out - think) * r.c.rate.output * x.chars) / tot);
  }
  for (const s of segs) {
    if (s.kind === 'output') add('carryOutput', s.usd);
    if (s.kind === 'unknown') add('unknown', s.usd);
    if (s.kind === 'summary') add('summary', s.usd);
    if (s.kind === 'human') add('human', s.usd);
    if (s.kind === 'tool') add('res:' + (s.tool.startsWith('mcp__') ? 'MCP' : s.tool), s.usd);
  }
  return L;
}

/** Что лежит в контексте уже на первом запросе чата, в токенах. */
export function startParts(led) {
  const out = { system: 0, skills: 0, agents: 0, mcp: 0, tools: 0, claudeMd: 0, hooks: 0, other: 0 }, plugins = {};
  const map = { skill_listing: 'skills', agent_listing_delta: 'agents', mcp_instructions_delta: 'mcp', deferred_tools_delta: 'tools', instructions: 'claudeMd', hook_additional_context: 'hooks' };
  for (const s of led.segs) {
    if (s.born !== 0) continue;
    out[s.kind === 'system' ? 'system' : (s.kind === 'att' && map[s.att]) || 'other'] += s.tokens;
    if (s.plugins) {
      const tot = sum(Object.values(s.plugins), (x) => x) || 1;
      for (const p in s.plugins) plugins[p] = (plugins[p] || 0) + (s.tokens * s.plugins[p]) / tot;
    }
  }
  return { parts: out, plugins };
}

export function mergeLeaks(list) {
  const out = {};
  for (const L of list) for (const k in L) {
    out[k] ??= {};
    for (const f in L[k]) out[k][f] = (out[k][f] || 0) + L[k][f];
  }
  return out;
}
