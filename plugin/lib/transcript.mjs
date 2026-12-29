// Потоковое чтение журналов Claude Code. Наружу отдаёт только длины, хэши и имена
// инструментов: сам текст переписки в памяти не задерживается.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { createHash } from 'node:crypto';
import { commandKind, shellReadsFile, shellFamily, filesInCommand, dataKind, isProjectDoc } from './classify.mjs';

export const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const hash = (s) => createHash('sha1').update(s).digest('base64').slice(0, 16);

export async function* readLines(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    try { yield JSON.parse(line); } catch { /* оборванная последняя строка */ }
  }
}

/** Все основные журналы сессий, новые первыми, вместе с журналами их сабагентов. */
export function listSessions(root = path.join(claudeDir(), 'projects')) {
  const out = [];
  for (const proj of safeDir(root)) {
    if (!proj.isDirectory()) continue;
    const dir = path.join(root, proj.name);
    for (const e of safeDir(dir)) {
      if (!e.isFile() || !/^[0-9a-f-]{36}\.jsonl$/i.test(e.name)) continue;
      const file = path.join(dir, e.name), id = e.name.slice(0, -6);
      const subs = walk(path.join(dir, id, 'subagents')).filter((f) => f.endsWith('.jsonl'));
      const st = fs.statSync(file);
      out.push({ id, file, subs, mtime: st.mtimeMs, size: st.size });
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}
const safeDir = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const walk = (d) => safeDir(d).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

/** Id всех ответов модели в файле, без повторов. */
export async function requestIds(file) {
  const ids = new Set();
  for await (const o of readLines(file)) {
    if (o.type === 'assistant' && o.message?.usage && o.message.model !== '<synthetic>') ids.add(o.message.id);
  }
  return ids;
}

/** Для просмотра файлов через терминал: данные это или документы проекта. Имена не храним. */
function viewLabels(command) {
  if (!command || shellFamily(command) !== 'просмотр файлов') return {};
  const f = filesInCommand(command);
  const share = (test) => (f.length ? f.filter(test).length / f.length : 0);
  return { viewFiles: f.length, viewData: share(dataKind), viewDocs: share(isProjectDoc) };
}
/** Отпечатки содержательных строк: по ним видно, что тот же текст уже показывали. */
function lineMarks(text) {
  const out = [];
  for (const l of text.split('\n')) {
    const x = l.replace(/^\s*\d+[\t→:]/, '').trim();
    if (x.length < 25) continue;
    let h = 2166136261;
    for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619);
    out.push([h >>> 0, x.length]);
  }
  return out;
}

// Провал теста/сборки по тексту: код выхода часто теряется за «| tail».
const FAILED = /\b[1-9]\d* (failed|failing|errors?)\b|^\s*(FAIL|ERROR)\b|error TS\d+|\bBUILD FAILED\b|# fail [1-9]/m;

const STRKEYS = new Set(['text', 'content', 'prompt', 'snippet']);
function textLen(v) {
  if (typeof v === 'string') return v.length;
  if (Array.isArray(v)) return v.reduce((n, x) => n + textLen(x), 0);
  if (v && typeof v === 'object') return Object.entries(v).reduce((n, [k, x]) => n + (STRKEYS.has(k) ? textLen(x) : 0), 0);
  return 0;
}
const imageTokens = (d) => {
  const w = d?.displayWidth || d?.originalWidth, h = d?.displayHeight || d?.originalHeight;
  return w && h ? Math.ceil((w * h) / 750) : 1500; // только как вес при делении, итог берётся из usage
};

function pluginShares(names, content) {
  // Список скиллов: строки «- имя: описание». Делим по префиксу плагина.
  const by = {};
  let cur = 'встроенные и свои';
  for (const line of String(content).split('\n')) {
    const m = line.match(/^- ([\w.-]+(?::[\w.-]+)*)/);
    if (m) cur = m[1].includes(':') ? m[1].split(':')[0] : 'встроенные и свои';
    by[cur] = (by[cur] || 0) + line.length + 1;
  }
  return by;
}

/**
 * Превращает файл в список событий:
 *  {k:'req', id, model, usage, t, out:[{tool,chars}], tools:[...]}
 *  {k:'add', kind, chars|img, ...метки}
 *  {k:'reset'}  {k:'human', chars, t, next}
 */
export async function parseThread(file) {
  const ev = [], reqs = new Map(), calls = new Map();
  let compactMeta = 0;
  for await (const o of readLines(file)) {
    const t = Date.parse(o.timestamp) || 0;
    if (o.type === 'system' && o.subtype === 'compact_boundary') {
      ev.push({ k: 'reset', t, pre: o.compactMetadata?.preTokens || 0, post: o.compactMetadata?.postTokens || 0 });
      compactMeta++;
    } else if (o.type === 'assistant' && o.message) {
      const m = o.message;
      if (m.model === '<synthetic>' || !m.usage) continue;
      let r = reqs.get(m.id);
      if (!r) {
        r = { k: 'req', id: m.id, model: m.model, usage: m.usage, t, effort: o.effort, version: o.version, out: [], tools: [] };
        reqs.set(m.id, r);
        ev.push(r);
      } else if ((m.usage.output_tokens || 0) >= (r.usage.output_tokens || 0)) r.usage = m.usage;
      for (const b of m.content || []) {
        if (b.type === 'text') r.out.push({ tool: 'текст', chars: b.text.length });
        if (b.type === 'tool_use') {
          const i = b.input || {};
          const call = {
            tool: b.name, file: i.file_path || i.notebook_path || null, offset: i.offset ?? null, limit: i.limit ?? null,
            cmd: /^(Bash|PowerShell)$/.test(b.name) ? commandKind(i.command) : null,
            cmdHash: i.command ? hash(i.command) : null,
            family: i.command ? shellFamily(i.command) : null,
            ...viewLabels(i.command),
            shellFile: i.command ? shellReadsFile(i.command) : null,
          };
          calls.set(b.id, call);
          r.tools.push(call);
          r.out.push({ tool: b.name, chars: JSON.stringify(i).length });
        }
      }
    } else if (o.type === 'user' && o.message) {
      const c = o.message.content;
      const blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : c || [];
      for (const b of blocks) {
        if (b.type === 'tool_result') {
          const call = calls.get(b.tool_use_id) || { tool: '?' };
          const parts = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content ?? '') }];
          const text = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
          const imgs = parts.filter((p) => p.type === 'image').length;
          const f = o.toolUseResult?.file;
          if (text) {
            ev.push({
              k: 'add', kind: 'tool', t, chars: text.length, hash: hash(text), marks: lineMarks(text), err: !!b.is_error,
              bad: !!b.is_error || (!!call.cmd && FAILED.test(text)), ...call,
              file: call.file || call.shellFile, lines: f?.numLines || 0, total: f?.totalLines || 0,
              whole: call.tool === 'Read' ? call.offset == null && call.limit == null : !!call.shellFile,
            });
          }
          for (let n = 0; n < imgs; n++) ev.push({ k: 'add', kind: 'image', t, img: imageTokens(f?.dimensions), tool: call.tool });
        } else if (b.type === 'image') ev.push({ k: 'add', kind: 'image', t, img: 1500, tool: 'от человека' });
        else if (b.type === 'text') {
          const human = !o.isMeta && !o.isCompactSummary && (o.origin ? o.origin.kind === 'human' : !/^\s*</.test(b.text) && !o.isSidechain);
          if (human) ev.push({ k: 'human', t, chars: b.text.length, next: /следующ\S*\s+(этап|стади|шаг|часть)|next\s+(stage|phase|step)|новая задача|new task/i.test(b.text.slice(0, 300)) });
          ev.push({ k: 'add', kind: o.isCompactSummary ? 'summary' : human ? 'human' : 'meta', t, chars: b.text.length });
        }
      }
    } else if (o.type === 'attachment' && o.attachment) {
      const a = o.attachment;
      const chars = o.rendered ? textLen(o.rendered)
        : a.type === 'hook_additional_context' ? textLen(a.content)
        : a.type === 'skill_listing' ? textLen(a.content) : 0;
      if (!chars) continue;
      const e = { k: 'add', kind: 'att', att: a.type, t, chars };
      if (a.type === 'skill_listing') e.plugins = pluginShares(a.names, a.content);
      if (a.type === 'hook_additional_context') e.hook = String(a.hookEvent || '');
      if (a.type === 'agent_listing_delta') e.plugins = pluginShares(null, (a.addedLines || []).join('\n'));
      if (a.type === 'mcp_instructions_delta') e.plugins = Object.fromEntries((a.addedNames || []).map((n, i) => [n, textLen(a.addedBlocks?.[i])]));
      ev.push(e);
    }
  }
  return ev;
}
