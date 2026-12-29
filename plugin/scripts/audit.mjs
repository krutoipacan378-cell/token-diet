#!/usr/bin/env node
// node audit.mjs [--out файл] [--sessions 10] [--min 100] [--exclude id] [--root папка]
import fs from 'node:fs';
import path from 'node:path';
import { runAudit } from '../lib/audit.mjs';
import { renderReport, renderBrief } from '../lib/report.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
try {
  const a = await runAudit({
    root: arg('root'), count: Number(arg('sessions', 10)) || 10, minRequests: Number(arg('min', 100)) || 100,
    exclude: [arg('exclude')].filter(Boolean),
  });
  if (!a.found) console.log(`Крупных сессий не нашлось: нужны чаты от ${a.minRequests} ответов модели. Можно снизить порог: --min 20`);
  else {
    const out = arg('out');
    if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, renderReport(a)); }
    console.log(renderBrief(a));
    if (out) console.log(`Полный отчёт: ${path.resolve(out)}`);
  }
} catch (e) {
  console.error('Аудит не удался: ' + e.message);
  process.exitCode = 1;
}
