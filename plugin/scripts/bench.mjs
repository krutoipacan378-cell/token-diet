#!/usr/bin/env node
// node bench.mjs [--model claude-sonnet-5-6] [--effort medium] [--runs 3] [--out файл.json] [--yes]
// Без --yes только показывает примерный расход и ничего не запускает.
import fs from 'node:fs';
import path from 'node:path';
import { estimate, runBench, renderBench, RUNS } from '../lib/bench.mjs';
import { TASKS } from '../lib/bench-tasks.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const model = arg('model', 'claude-sonnet-5-6'), effort = arg('effort', 'medium'), runs = Number(arg('runs', RUNS)) || RUNS;
try {
  const e = estimate(model, runs);
  if (!e) throw new Error(`не знаю цену модели ${model}, расход не посчитать`);
  console.log(`${TASKS.length} задачи × ${runs} раза × 2 (с плагином и без) = ${TASKS.length * runs * 2} запусков, модель ${model}, effort ${effort}.`);
  console.log(`Примерный расход: от $${e[0].toFixed(1)} до $${e[1].toFixed(1)} по прайсу API. На подписке это спишется из лимита.`);
  if (!process.argv.includes('--yes')) console.log('Ничего не запущено. Нужен явный ответ «да».');
  else {
    const js = process.env.TOKEN_DIET_FAKE_CLAUDE; // только для тестов
    const b = await runBench({ model, effort, runs, bin: js ? [process.execPath, js] : ['claude'], log: (s) => console.log(s) });
    const out = arg('out');
    if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(b, null, 1)); }
    console.log('\n' + renderBench(b));
  }
} catch (err) {
  console.error('Bench не удался: ' + err.message);
  process.exitCode = 1;
}
