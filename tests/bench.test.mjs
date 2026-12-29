import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TASKS, FILES } from '../plugin/lib/bench-tasks.mjs';
import { checkTask, renderBench, estimate } from '../plugin/lib/bench.mjs';
import { tmp } from './helpers.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const run = (args, env = {}) => spawnSync(process.execPath, [at('../plugin/scripts/bench.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

const GOOD = {
  'ошибка': { 'stats.mjs': 'export const median=(l)=>{const s=[...l].sort((a,b)=>a-b),i=s.length>>1;return s.length?(s.length%2?s[i]:(s[i-1]+s[i])/2):NaN};' },
  'функция': { 'csv.mjs': `export function parseCsv(t){const R=[];let r=[],f='',q=false;t=t.replace(/\\r\\n/g,'\\n');for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){r.push(f);f=''}else if(c==='\\n'){r.push(f);R.push(r);r=[];f=''}else f+=c}if(f||r.length){r.push(f);R.push(r)}return R}` },
  'два файла': {
    'stats.mjs': 'export const mean=(l)=>l.reduce((a,b)=>a+b,0)/l.length;export const max=(l)=>Math.max(...l);export const min=(l)=>Math.min(...l);',
    'cli.mjs': FILES['cli.mjs'].replace('{ mean }', '* as S').replace('console.log(mean(', "const k=process.argv[4]||'mean';if(!['mean','max','min'].includes(k)){console.error('bad');process.exit(2)}console.log(S[k]("),
  },
};
test('задачи: исходник проверку не проходит, верное решение проходит', () => {
  for (const t of TASKS) {
    const d = tmp('задача'), put = (o) => { for (const f in o) fs.writeFileSync(path.join(d, f), o[f]); };
    put(FILES); assert.equal(checkTask(d, t), false, t.id);
    put(GOOD[t.id]); assert.equal(checkTask(d, t), true, t.id);
  }
});

test('без --yes ничего не запускается', () => {
  const r = run([], { TOKEN_DIET_FAKE_CLAUDE: '/нет/такого.mjs' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /18 запусков[\s\S]*Примерный расход[\s\S]*Ничего не запущено/);
  assert.equal(run(['--model', 'неизвестная']).status, 1);
  assert.ok(estimate('claude-opus-5-6')[0] < estimate('claude-opus-5-6')[1]);
});

test('полный прогон на подделке: подсказка ведёт в новый чат, настройки убраны', () => {
  const cfg = tmp('профиль'), out = path.join(cfg, 'итог.json');
  const r = run(['--yes', '--runs', '1', '--out', out], { TOKEN_DIET_FAKE_CLAUDE: at('./fake-claude.mjs'), CLAUDE_CONFIG_DIR: cfg });
  assert.equal(r.status, 0, r.stderr);
  const b = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(b.runs.length, 6);
  assert.ok(b.runs.filter((x) => x.arm === 'с').every((x) => x.hint && !x.error));
  assert.ok(b.runs.filter((x) => x.task === 'ошибка').every((x) => x.ok));
  assert.ok(b.runs.filter((x) => x.task !== 'ошибка').every((x) => !x.ok));
  assert.ok(!fs.existsSync(path.join(cfg, 'plugins/data/token-diet-bench-inline')));
  assert.deepEqual(fs.readdirSync(path.join(cfg, 'projects')), []);
});

test('вывод bench: осторожен при пересечении и при потере качества', () => {
  const mk = (c, ok = true) => ({ model: 'm', effort: 'e', spent: 1, oldContext: 1, weight: { 'с': 1, 'без': 1 }, runs: TASKS.flatMap((t) => ['без', 'с'].flatMap((arm) => [0, 1, 2].map((i) => ({ task: t.id, arm, usd: arm === 'с' ? c[i] : [3, 4, 5][i], turns: 3, ok: arm === 'без' || ok, hint: true })))) });
  assert.match(renderBench(mk([1, 2, 2.5])), /не пересекаются/);
  assert.match(renderBench(mk([1, 2, 3.5])), /уверенной разницы нет/);
  assert.match(renderBench(mk([1, 1, 1], false)), /Качество с плагином хуже/);
  assert.match(renderBench(mk([6, 7, 8])), /дороже/);
});
