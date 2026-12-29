#!/usr/bin/env node
// Соседние плагины, их постоянный вес и хуки. Вес берём у самого Claude Code.
import { spawnSync } from 'node:child_process';
import { findNeighbours, renderCompat } from '../lib/compat.mjs';

const weights = {}, list = findNeighbours();
for (const n of list.filter((x) => x.kind === 'плагин')) {
  const r = spawnSync('claude', ['plugin', 'details', n.id], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (r.error?.code === 'ENOENT') break;
  const m = r.stdout?.match(/Always-on:\s*[~<]?\s*([\d\s.,\u00a0\u202f]+)\s*tok/);
  if (m) weights[n.id] = Number(m[1].replace(/\D/g, '')) || 0;
}
console.log(renderCompat(list, weights));
if (Object.keys(weights).length) console.log('Вес: оценка команды claude plugin details. Измеренный вес в ваших чатах есть в отчёте аудита.');
