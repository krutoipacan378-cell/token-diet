#!/usr/bin/env node
// Бесплатно: оценка эффекта защит по старым логам. node replay.mjs [--root папка] [--exclude id]
import { runAudit } from '../lib/audit.mjs';
import { renderReplay } from '../lib/replay.mjs';

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
try { console.log(renderReplay(await runAudit({ root: arg('root'), exclude: [arg('exclude')].filter(Boolean) }))); }
catch (e) { console.error('Не получилось: ' + e.message); process.exitCode = 1; }
