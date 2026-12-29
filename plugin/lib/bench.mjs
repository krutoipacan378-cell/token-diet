// Живое сравнение: «большой старый чат, потом новая задача».
// Без плагина: задача идёт в том же чате. С плагином: если подсказка появилась, начинаем новый.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { costOf, priceFor } from './prices.mjs';
import { HINT_GROWTH } from './guards.mjs';
import { claudeDir } from './transcript.mjs';
import { FILES, TASKS, FILLER_FILES, filler } from './bench-tasks.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const RUNS = 3;

/** Грубый расчёт до запуска: [низ, верх] в долларах. */
export function estimate(model, runs = RUNS) {
  const p = priceFor(model);
  if (!p) return null;
  const one = (base, fill, turns, out) => {
    const old = fill * (p.w1h + (turns.prep - 1) * p.read) + base * p.w1h;
    const a = turns.task * (base + fill) * p.read + 6000 * p.w1h + out * p.output;
    const b = turns.task * base * p.read + (base + 6000) * p.w1h + out * p.output + (base + fill) * p.read;
    return (old + TASKS.length * runs * (a + b)) / 1e6;
  };
  return [one(15000, 80000, { prep: 2, task: 5 }, 1500), one(35000, 130000, { prep: 7, task: 14 }, 7000)];
}

function claude(args, { cwd, bin, onLine, timeout = 300000 }) {
  return new Promise((done) => {
    const env = { ...process.env };
    // Иначе вложенный запуск считает себя частью текущей сессии.
    for (const k of Object.keys(env)) if (/^(CLAUDECODE$|CLAUDE_(?!CONFIG_DIR))/.test(k)) delete env[k];
    const c = spawn(bin[0], [...bin.slice(1), ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let buf = '', err = '', result = null, stopped = false;
    const stop = () => { stopped = true; c.kill(); };
    const timer = setTimeout(stop, timeout);
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        let o; try { o = JSON.parse(l); } catch { continue; }
        if (o.type === 'result') result = o;
        if (onLine?.(o)) stop();
      }
    });
    c.stderr.on('data', (d) => { err = (err + d).slice(-500); });
    c.on('error', (e) => { clearTimeout(timer); done({ error: e.message }); });
    c.on('close', () => { clearTimeout(timer); done({ result, stopped, error: result ? (result.is_error ? String(result.result || result.subtype) : null) : stopped ? null : err || 'нет ответа' }); });
  });
}

const usd = (model, r) => (r?.usage ? costOf(model, r.usage).total : 0);
const promptOf = (u) => (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);

function reset(dir) {
  for (const f of fs.readdirSync(dir)) if (f !== 'материалы') fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  for (const [f, t] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, f), t);
}
export function checkTask(dir, task) {
  const f = path.join(dir, 'проверка.test.mjs');
  fs.writeFileSync(f, task.check);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // с ней вложенный node --test молча ничего не запускает
  const r = spawnSync(process.execPath, ['--test', f], { cwd: dir, timeout: 30000, encoding: 'utf8', windowsHide: true, env });
  fs.rmSync(f, { force: true });
  return r.status === 0;
}

/** Журнал старого чата. --fork-session не годится: хук первого сообщения ещё не видит журнала. */
function findLog(id) {
  const root = path.join(claudeDir(), 'projects');
  for (const d of fs.readdirSync(root)) if (fs.existsSync(path.join(root, d, id + '.jsonl'))) return path.join(root, d, id + '.jsonl');
  throw new Error('не нашёл журнал старого чата');
}
function copySession(file, id) {
  const next = randomUUID();
  fs.writeFileSync(path.join(path.dirname(file), next + '.jsonl'), fs.readFileSync(file, 'utf8').replaceAll(id, next));
  return next;
}

export async function runBench({ model, effort, runs = RUNS, bin = ['claude'], log = () => {} }) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'token-diet-bench-'));
  const dir = path.join(top, 'проект'), plug = path.join(top, 'плагин'), name = 'token-diet-bench';
  const data = path.join(claudeDir(), 'plugins/data', name + '-inline');
  let oldLog = null;
  try {
    fs.mkdirSync(path.join(dir, 'материалы'), { recursive: true });
    for (let i = 0; i < FILLER_FILES; i++) fs.writeFileSync(path.join(dir, 'материалы', `журнал-${i + 1}.txt`), filler(i));
    reset(dir);
    // Копия плагина под другим именем: настройки установленного плагина не трогаем.
    fs.cpSync(ROOT, plug, { recursive: true });
    const mf = path.join(plug, '.claude-plugin/plugin.json');
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), name }));
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, 'config.json'), '{"mode":"on"}');

    const common = ['--model', model, '--effort', effort, '--setting-sources', 'project', '--strict-mcp-config', '--tools', 'Read,Edit,Write,Bash',
      '--allowedTools', 'Read,Edit,Write,Bash(node *)', '--permission-mode', 'acceptEdits', '--max-turns', '30', '--max-budget-usd', '2', '--output-format', 'stream-json', '--verbose'];
    const go = (prompt, extra, onLine) => claude(['-p', prompt, ...common, ...extra], { cwd: dir, bin, onLine });
    const out = { model, effort, runs: [], weight: {}, spent: 0 };
    const need = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error}`); out.spent += usd(model, r.result); return r.result; };

    for (const arm of ['без', 'с']) {
      let first = 0;
      need(await go('Ответь одним словом: готов', arm === 'с' ? ['--plugin-dir', plug] : [], (o) => { if (o.type === 'assistant' && !first) first = promptOf(o.message.usage || {}); }), 'замер веса');
      out.weight[arm] = first;
    }
    log(`Вес чата до работы: без плагина ${out.weight['без']}, с плагином ${out.weight['с']}`);

    const old = randomUUID();
    let ctx = 0;
    need(await go(`Прочитай целиком все файлы в папке «материалы»: журнал-1.txt ... журнал-${FILLER_FILES}.txt. Используй Read. Потом ответь одним словом: прочитал`, ['--session-id', old],
      (o) => { if (o.type === 'assistant') ctx = Math.max(ctx, promptOf(o.message.usage || {})); }), 'подготовка старого чата');
    oldLog = findLog(old);
    out.oldContext = ctx;
    if (ctx - out.weight['с'] < HINT_GROWTH * 1.1) throw new Error(`старый чат вышел маленьким (${ctx}), подсказка не сработает. Остановился, чтобы не тратить лимит`);
    log(`Старый чат готов: ${ctx} токенов`);

    for (let n = 0; n < runs; n++) for (const task of TASKS) {
      // Чередуем порядок, чтобы прогрев кэша не помогал одной стороне.
      for (const arm of n % 2 ? ['с', 'без'] : ['без', 'с']) {
        reset(dir);
        const resume = ['--resume', copySession(oldLog, old)];
        let r, hint = false, extra = 0;
        if (arm === 'без') r = await go(task.prompt, resume);
        else {
          r = await go(task.prompt, [...resume, '--plugin-dir', plug], (o) => (hint ||= o.subtype === 'informational' && /Token Diet/.test(o.content || '')));
          if (hint) {
            extra = (ctx * priceFor(model).read) / 1e6; // прерванный запрос в счёт не попадает, считаем его целиком
            reset(dir);
            r = await go(task.prompt, ['--plugin-dir', plug]);
          }
        }
        const usdRun = usd(model, r.result) + extra;
        out.spent += usdRun;
        const row = { task: task.id, arm, n: n + 1, usd: usdRun, turns: r.result?.num_turns || 0, ok: !r.error && checkTask(dir, task), hint, error: r.error || null };
        out.runs.push(row);
        log(`${task.id}, ${arm} плагин${arm === 'с' ? 'ом' : 'а'}, ${n + 1}/${runs}: $${usdRun.toFixed(3)}, ходов ${row.turns}, проверка ${row.ok ? 'прошла' : 'не прошла'}${row.error ? ', ошибка запуска' : ''}`);
      }
    }
    return out;
  } finally {
    // Папка журналов bench названа по временной папке, чужих чатов в ней нет.
    if (oldLog && /token-diet-bench-/.test(path.basename(path.dirname(oldLog)))) fs.rmSync(path.dirname(oldLog), { recursive: true, force: true });
    fs.rmSync(data, { recursive: true, force: true });
    try { fs.rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* временная папка занята */ }
  }
}

export function renderBench(b) {
  const f = (x) => '$' + x.toFixed(3).replace('.', ',');
  const st = (rows, k) => { const v = rows.map((r) => r[k]).sort((x, y) => x - y); return { min: v[0] ?? 0, mid: v[v.length >> 1] ?? 0, max: v.at(-1) ?? 0 }; };
  const pick = (arm, id) => b.runs.filter((r) => r.arm === arm && (!id || r.task === id));
  const L = [`Модель ${b.model}, effort ${b.effort}. Старый чат: ${b.oldContext} токенов. Всего потрачено: ${f(b.spent)}`,
    `Вес плагина в новом чате: ${b.weight['с'] - b.weight['без']} токенов`, '',
    '| Задача | Плагин | Цена: середина (от–до) | Ходы: середина (от–до) | Проверка |', '|---|---|---|---|---|'];
  let apart = 0;
  for (const id of [...new Set(b.runs.map((r) => r.task))]) {
    const S = {};
    for (const arm of ['без', 'с']) {
      const rows = pick(arm, id), u = (S[arm] = st(rows, 'usd')), t = st(rows, 'turns');
      L.push(`| ${id} | ${arm === 'с' ? 'да' : 'нет'} | ${f(u.mid)} (${f(u.min)}–${f(u.max)}) | ${t.mid} (${t.min}–${t.max}) | ${rows.filter((r) => r.ok).length} из ${rows.length} |`);
    }
    if (S['с'].max < S['без'].min) apart++;
    if (S['с'].min > S['без'].max) apart--;
  }
  const sum = (arm) => pick(arm).reduce((n, r) => n + r.usd, 0), a = sum('без'), c = sum('с'), ok = (arm) => pick(arm).filter((r) => r.ok).length;
  const n = new Set(b.runs.map((r) => r.task)).size;
  L.push('', `Сумма: без плагина ${f(a)}, с плагином ${f(c)} (${c <= a ? '−' : '+'}${Math.abs((1 - c / a) * 100).toFixed(0)}%). Подсказка появилась ${pick('с').filter((r) => r.hint).length} раз из ${pick('с').length}.`);
  if (b.runs.some((r) => r.error)) L.push('Часть запусков упала с ошибкой: сравнение ненадёжно.');
  const verdict = ok('с') < ok('без') ? 'Качество с плагином хуже: подсказку лучше оставить выключенной.'
    : apart === n ? 'На этих задачах дешевле с плагином, разбросы не пересекаются.'
    : apart === -n ? 'На этих задачах дороже с плагином: подсказку лучше оставить выключенной.'
    : 'Разбросы пересекаются: уверенной разницы нет.';
  L.push(verdict, 'Это 3 маленькие задачи и человек, который всегда слушается подсказки. На всю работу вывод не переносится.');
  return L.join('\n');
}
