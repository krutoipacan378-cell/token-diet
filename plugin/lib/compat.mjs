// Соседи: какие плагины и хуки уже стоят и не делает ли кто-то то же самое.
// Только чтение файлов. Ничего чужого не меняем и не запускаем.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeDir } from './transcript.mjs';

const KNOWN = [
  [/^(ecc|everything-claude-code)$/i, 'Everything Claude Code', 'набор скиллов, агентов и хуков'],
  [/\brtk\b/i, 'RTK', 'сжимает вывод команд терминала'],
  [/caveman/i, 'Caveman', 'короткие ответы модели'],
  [/context-mode/i, 'Context Mode', 'держит вывод инструментов вне контекста'],
  [/token-optimi[sz]er|claude-lean/i, 'Token Optimizer', 'уменьшает стартовый вес и вывод'],
  [/token-?diet|headroom|\bsnip\b|claude-mem/i, 'похожий инструмент', 'экономия токенов или память'],
];
export const known = (name) => { const k = KNOWN.find(([re]) => re.test(name)); return k ? { title: k[1], does: k[2] } : null; };

const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*(\/\/|#).*$/gm, ' ');

/** Разбирает карту хуков: событие, фильтр, упоминает ли код /clear и /compact. */
function readHooks(map, root, env) {
  const out = [];
  for (const [event, groups] of Object.entries(map || {})) for (const g of Array.isArray(groups) ? groups : []) for (const h of g.hooks || []) {
    const line = [h.command, ...(h.args || []), h.prompt].filter(Boolean).join(' ');
    // ECC передаёт список профилей последним словом: «standard,strict».
    const prof = line.match(/\s((?:minimal|standard|strict)(?:,(?:minimal|standard|strict))*)(?=\s|"|$)/)?.[1];
    const active = !prof || prof.split(',').includes((env.ECC_HOOK_PROFILE || 'standard').toLowerCase());
    let code = line;
    for (const m of line.matchAll(/[^\s"'`=]+\.(?:c|m)?(?:js|ts|sh|py|ps1)\b/g)) {
      const rel = m[0].replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?[\\/]?/, '');
      try {
        const f = path.resolve(root, rel);
        if (fs.statSync(f).size < 500000) code += '\n' + noComments(fs.readFileSync(f, 'utf8'));
      } catch { /* путь собирается на лету */ }
    }
    out.push({ event, matcher: g.matcher || '*', active, clear: /(^|[^\w/.-])\/clear\b/.test(code), compact: /(^|[^\w/.-])\/compact\b/.test(code) });
  }
  return out;
}

function enabledMap(dir, project) {
  const out = {};
  for (const f of [path.join(dir, 'settings.json'), project && path.join(project, '.claude/settings.json'), project && path.join(project, '.claude/settings.local.json')].filter(Boolean))
    Object.assign(out, json(f)?.enabledPlugins);
  return out;
}

export function findNeighbours({ dir = claudeDir(), project = process.cwd(), env = process.env, self = 'token-diet' } = {}) {
  const enabled = enabledMap(dir, project), list = [];
  for (const [id, installs] of Object.entries(json(path.join(dir, 'plugins/installed_plugins.json'))?.plugins || {})) {
    const name = id.split('@')[0];
    if (name === self || enabled[id] !== true) continue;
    const here = installs.find((i) => !i.projectPath || !project || path.resolve(i.projectPath) === path.resolve(project));
    if (!here) continue;
    const root = here.installPath, man = json(path.join(root, '.claude-plugin/plugin.json')) || {};
    const maps = [json(path.join(root, 'hooks/hooks.json'))?.hooks];
    for (const h of [man.hooks].flat().filter(Boolean)) maps.push(typeof h === 'string' ? json(path.join(root, h))?.hooks : h.hooks || h);
    list.push({ id, name, kind: 'плагин', known: known(name), hooks: maps.flatMap((m) => readHooks(m, root, env)) });
  }
  for (const f of [path.join(dir, 'settings.json'), project && path.join(project, '.claude/settings.json'), project && path.join(project, '.claude/settings.local.json')].filter(Boolean)) {
    const hooks = json(f)?.hooks;
    if (!hooks) continue;
    const text = JSON.stringify(hooks);
    list.push({ id: 'хуки из ' + path.basename(f), name: known(text)?.title || 'настройки', kind: 'настройки', known: known(text), hooks: readHooks(hooks, project || dir, env) });
  }
  const main = json(process.env.CLAUDE_CONFIG_DIR ? path.join(dir, '.claude.json') : path.join(os.homedir(), '.claude.json'));
  for (const s of Object.keys(main?.mcpServers || {})) if (known(s)) list.push({ id: s, name: s, kind: 'MCP', known: known(s), hooks: [] });
  try {
    for (const s of fs.readdirSync(path.join(dir, 'skills'))) if (known(s)) list.push({ id: s, name: s, kind: 'скилл', known: known(s), hooks: [] });
  } catch { /* папки нет */ }
  return list;
}

/** Кто уже советует /clear человеку в те же моменты. Совет /compact по счётчику правок это другое. */
export const sameAsClearHint = (list) => list.filter((n) => n.hooks.some((h) => h.active && h.clear && /^(UserPromptSubmit|Stop|SessionStart)$/.test(h.event)));

export function renderCompat(list, weights = {}) {
  const out = [], hooked = list.filter((n) => n.hooks.length), same = sameAsClearHint(list);
  if (!list.length) return 'Других плагинов и хуков не найдено.';
  for (const n of list) {
    const on = n.hooks.filter((h) => h.active), ours = on.filter((h) => h.event === 'UserPromptSubmit').length;
    if (!n.known && !n.hooks.length && !weights[n.id]) continue;
    out.push(`- ${n.known ? `${n.known.title} (${n.known.does})` : n.name}, ${n.kind}: ` + [
      weights[n.id] && `постоянный вес ~${weights[n.id].toLocaleString('ru-RU')} токенов`,
      n.hooks.length ? `хуков ${on.length}${on.length < n.hooks.length ? ` активных из ${n.hooks.length}` : ''}, на отправку сообщения ${ours}` : 'хуков нет',
      on.some((h) => h.compact) && !same.includes(n) && 'есть совет /compact, это другая подсказка',
    ].filter(Boolean).join('; '));
  }
  const names = new Set(list.map((n) => n.known?.title));
  const absent = ['Everything Claude Code', 'RTK', 'Caveman', 'Context Mode', 'Token Optimizer'].filter((x) => !names.has(x));
  if (absent.length) out.push(`- Не найдены: ${absent.join(', ')}`);
  out.push(same.length ? `Подсказку про /clear уже даёт ${same.map((n) => n.name).join(', ')}: своя будет молчать.` : `Такой же подсказки про /clear ни у кого нет, своя может работать.${hooked.length ? '' : ' Чужих хуков нет.'}`);
  return out.join('\n');
}
