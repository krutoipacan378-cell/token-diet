// Настройки и память плагина. Всё лежит в CLAUDE_PLUGIN_DATA, файлы ~/.claude/settings не трогаем.
import fs from 'node:fs';
import path from 'node:path';

export const GUARDS = { clearHint: 'подсказка про /clear', promptHint: 'короткий вариант сообщения над строкой ввода' };
export const MODES = { observe: 'только наблюдать', on: 'защиты включены', off: 'всё выключено' };
const DEFAULTS = { mode: 'observe', guards: { clearHint: true, promptHint: false } };

export function readConfig(dir) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
    return { mode: MODES[c.mode] ? c.mode : DEFAULTS.mode, guards: { ...DEFAULTS.guards, ...c.guards } };
  } catch { return structuredClone(DEFAULTS); }
}
export function writeConfig(dir, cfg) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'config.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(cfg, null, 2));
  fs.renameSync(f + '.tmp', f);
}

/** true только при первом вызове для этой сессии и защиты. */
export function firstTime(dir, session, guard) {
  const d = path.join(dir, 'sessions');
  fs.mkdirSync(d, { recursive: true });
  const name = `${String(session).replace(/[^\w-]/g, '_').slice(0, 80)}.${guard}`;
  try { fs.writeFileSync(path.join(d, name), '', { flag: 'wx' }); } catch { return false; }
  const old = Date.now() - 30 * 864e5;
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    try { if (fs.statSync(p).mtimeMs < old) fs.unlinkSync(p); } catch { /* удалил другой процесс */ }
  }
  return true;
}

/** Журнал наблюдений: только числа, без текста и путей. */
export function record(dir, row) {
  const f = path.join(dir, 'events.jsonl');
  try { if (fs.statSync(f).size > 200000) fs.renameSync(f, f + '.old'); } catch { /* файла ещё нет */ }
  fs.appendFileSync(f, JSON.stringify(row) + '\n');
}
export function readEvents(dir) {
  try { return fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; }
}
