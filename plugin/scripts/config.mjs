#!/usr/bin/env node
// node config.mjs <папка данных> [off|on|observe|status] [имя защиты]
import { readConfig, writeConfig, readEvents, GUARDS, MODES } from '../lib/state.mjs';

const [dir, raw = 'off', guard] = process.argv.slice(2).flatMap((x, i) => (i ? x.trim().split(/\s+/).filter(Boolean) : [x]));
const WORDS = { выключить: 'off', выкл: 'off', включить: 'on', вкл: 'on', наблюдать: 'observe', статус: 'status' };
const cmd = WORDS[raw.toLowerCase()] || raw.toLowerCase();
try {
  if (!dir || dir.includes('${')) throw new Error('не передана папка данных плагина');
  const cfg = readConfig(dir);
  if (!['off', 'on', 'observe', 'status'].includes(cmd)) throw new Error(`не знаю «${raw}». Можно: off, on, observe, status`);
  if (guard && !GUARDS[guard]) throw new Error(`нет защиты «${guard}». Есть: ${Object.keys(GUARDS).join(', ')}`);
  if (guard && cmd === 'observe') throw new Error('режим наблюдения общий, без имени защиты');
  if (cmd !== 'status') {
    if (guard) { cfg.guards[guard] = cmd === 'on'; if (cmd === 'on' && cfg.mode === 'off') cfg.mode = 'observe'; } else cfg.mode = cmd;
    writeConfig(dir, cfg);
  }
  console.log(`Режим: ${MODES[cfg.mode]}`);
  for (const g in GUARDS) console.log(`- ${g} (${GUARDS[g]}): ${cfg.mode !== 'off' && cfg.guards[g] ? 'включена' : 'выключена'}${cfg.mode === 'observe' && cfg.guards[g] && g === 'clearHint' ? ', но молчит: идёт наблюдение' : ''}`);
  const ev = readEvents(dir);
  console.log(`Срабатываний записано: ${ev.length}, из них показано вам: ${ev.filter((e) => e.mode === 'on').length}`);
} catch (e) {
  console.error('Не получилось: ' + e.message);
  process.exitCode = 1;
}
