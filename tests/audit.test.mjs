import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { priceFor, costOf } from '../plugin/lib/prices.mjs';
import { dataKind, isProjectDoc, commandKind, shellFamily } from '../plugin/lib/classify.mjs';
import { parseThread } from '../plugin/lib/transcript.mjs';
import { buildLedger } from '../plugin/lib/ledger.mjs';
import { analyzeThread } from '../plugin/lib/leaks.mjs';
import { replayHint } from '../plugin/lib/replay.mjs';
import { runAudit } from '../plugin/lib/audit.mjs';
import { renderReport } from '../plugin/lib/report.mjs';
import { tmp, usage, human, reply, call, result, compact, writeLog, uuid } from './helpers.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const run = async (rows) => {
  const led = buildLedger(await parseThread(writeLog(path.join(tmp(), 'a.jsonl'), rows)));
  return { led, L: analyzeThread(led, false) };
};

test('цены: версии не путаются, неизвестная модель не выдумывается', () => {
  assert.equal(priceFor('claude-opus-5-6').input, 4);
  assert.equal(priceFor('claude-opus-5').input, 5);
  assert.equal(priceFor('claude-opus-5-20260101').input, 5);
  assert.equal(priceFor('claude-opus-4-20250514').input, 15);
  assert.equal(priceFor('claude-opus-4-8').input, 5);
  assert.equal(priceFor('claude-fable-5-2').read, 0.2);
  assert.equal(priceFor('claude-sonnet-5').read, 0.2);
  assert.equal(priceFor('claude-haiku-5-5', 200000).input, 0.5);
  assert.equal(priceFor('claude-opus-5-6', 0, { speed: 'fast' }).output, 40);
  assert.equal(priceFor('other-model'), null);
});

test('цена ответа: часовой кэш дороже пятиминутного', () => {
  const m = 1e6;
  near(costOf('claude-opus-5-6', usage(0, m, 0)).total, 8);
  near(costOf('claude-opus-5-6', { cache_creation_input_tokens: m }).total, 5);
  near(costOf('claude-opus-5-6', usage(m, 0, m)).total, 20.2);
});

test('типы файлов', () => {
  assert.equal(dataKind('C:\\проект\\package-lock.json'), 'lock');
  assert.equal(dataKind('/a/dist/index.js'), 'build');
  assert.equal(dataKind('/a/lib/x.min.js'), 'minified');
  assert.equal(dataKind('/a/data/rows.json'), 'data');
  for (const f of ['package.json', 'tsconfig.app.json', 'src/builder.ts', 'src/app.ts']) assert.equal(dataKind('/a/' + f), null, f);
  assert.ok(isProjectDoc('/a/PROGRESS.md') && isProjectDoc('DECISIONS.md') && !isProjectDoc('/a/lesson.md'));
});

test('типы команд: слово test в кавычках не считается', () => {
  for (const c of ['npm test', 'cd "a b" && npx vitest run', 'npm run test:unit -- --x', 'pytest -q', 'node --test tests/', 'CI=1 pnpm test | tail -5']) assert.equal(commandKind(c), 'test', c);
  for (const c of ['npm run build', 'npx tsc --noEmit', 'cargo build --release', 'npm install']) assert.equal(commandKind(c), 'build', c);
  for (const c of ['git commit -m "npm test"', 'cat test.txt', 'ls build', 'echo make', "cat <<'E'\nnpm test\nE"]) assert.equal(commandKind(c), null, c);
  assert.equal(shellFamily('cd x && sed -n 1,5p a.ts'), 'просмотр файлов');
});

test('usage одного ответа считается один раз, стоимость раскладывается без остатка', async () => {
  const u = usage(0, 50000, 100);
  const { led } = await run([
    human(0, 'сделай'), reply(1, 'm1', { ...u, output_tokens: 5 }, [{ type: 'text', text: 'а' }]),
    reply(1, 'm1', u, [call('t1', 'Bash', { command: 'ls' })]), result(1, 't1', 'строка\n'.repeat(900)),
    reply(2, 'm2', usage(50000, 3000, 200)),
  ]);
  assert.equal(led.totals.requests, 2);
  assert.equal(led.totals.tokens.output, 300);
  assert.equal(led.totals.tokens.write, 53000);
  const t = led.totals.usd;
  near(led.segs.reduce((a, s) => a + s.usd, 0), t.input + t.write + t.read);
});

test('повтор: тот же текст виден, после сжатия повтором не считается', async () => {
  const text = Array.from({ length: 80 }, (_, i) => `const переменная_${i} = вычислить(${i * 7});`).join('\n');
  const read = (n, min, r, w) => [reply(min, 'm' + n, usage(r, w, 50), [call('t' + n, 'Read', { file_path: '/п/a.ts' })]), result(min, 't' + n, text)];
  const rows = [human(0, 'раз'), ...read(1, 1, 0, 20000), ...read(2, 2, 20000, 1500), reply(3, 'm3', usage(21500, 1500, 10))];
  const a = await run(rows);
  assert.equal(a.L.reread.n, 1);
  assert.equal(a.L.repeatFull.n, 1);
  rows.splice(3, 0, reply(1, 'mid', usage(20000, 1500, 10)), compact(1));
  const b = await run(rows);
  assert.equal(b.L.reread, undefined);
  assert.equal(b.L.rereadAfterCompact.n, 1);
});

test('сброс кэша: пауза и смена модели различаются, сжатие не в счёт', async () => {
  const { L } = await run([
    human(0, 'раз'), reply(0, 'a', usage(0, 100000, 10)), reply(1, 'b', usage(100000, 100, 10)),
    human(200, 'два'), reply(200, 'c', usage(0, 100200, 10)),
    reply(201, 'd', usage(0, 100300, 10), undefined, 'claude-sonnet-5-6'),
    compact(202), reply(202, 'e', usage(0, 30000, 10), undefined, 'claude-sonnet-5-6'),
  ]);
  assert.equal(L.cachePause.n, 1);
  assert.equal(L.cacheModel.n, 1);
  assert.equal(L.cache.n, 2);
});

test('новая задача: старый контекст считается только после границы', async () => {
  const { L } = await run([
    human(0, 'раз'), reply(0, 'a', usage(0, 20000, 10), [call('t', 'Bash', { command: 'ls' })]), result(0, 't', 'имя файла\n'.repeat(9000)),
    reply(1, 'b', usage(20000, 80000, 10)),
    human(2, 'Следующий этап по плану'), reply(2, 'c', usage(100000, 50, 10)), reply(3, 'd', usage(100050, 50, 10)),
  ]);
  near(L.multitask.usd, (2 * 80000 * 0.2) / 1e6, 0.001);
});

test('аудит целиком: копия чата не удваивает счёт, путей и текста в отчёте нет', async () => {
  const root = path.join(tmp(), 'projects'), secret = 'СЕКРЕТНЫЙ_ТЕКСТ';
  const rows = [human(0, secret)];
  for (let i = 0; i < 120; i++) rows.push(reply(i, 'm' + i, usage(i ? 20000 + i * 10 : 0, i ? 10 : 20000, 5), [call('t' + i, 'Read', { file_path: '/личное/' + secret })]), result(i, 't' + i, secret));
  writeLog(path.join(root, 'proj', uuid(1) + '.jsonl'), rows);
  writeLog(path.join(root, 'proj', uuid(2) + '.jsonl'), [...rows, reply(130, 'new', usage(21200, 10, 5))]);
  writeLog(path.join(root, 'proj', uuid(1), 'subagents', 'agent-x.jsonl'), [reply(5, 's1', usage(0, 9000, 5))]);
  const a = await runAudit({ root });
  assert.equal(a.found, 1);
  assert.ok(a.totals.requests >= 121 && a.totals.requests <= 122);
  const out = renderReport(a);
  assert.ok(!out.includes(secret) && !out.includes('личное') && !out.includes('NaN') && !out.includes('undefined'));
});

test('скрипт аудита: пустая папка и битый журнал не роняют', () => {
  const root = tmp(), script = fileURLToPath(new URL('../plugin/scripts/audit.mjs', import.meta.url));
  fs.mkdirSync(path.join(root, 'p'));
  fs.writeFileSync(path.join(root, 'p', uuid(3) + '.jsonl'), '{"type":"assistant"}\n{битая строка');
  assert.match(execFileSync('node', [script, '--root', root], { encoding: 'utf8' }), /не нашлось/);
});

test('прогон подсказки: выгода при большом старом контексте, убыток виден', async () => {
  const rows = (extra) => [
    human(0, 'раз'), reply(0, 'a', usage(0, 20000, 10), [call('t', 'Bash', { command: 'ls' })]), result(0, 't', 'имя файла\n'.repeat(9000)),
    reply(1, 'b', usage(20000, 90000, 10)), human(2, 'Новая задача'),
    ...Array.from({ length: extra }, (_, i) => reply(3 + i, 'r' + i, usage(110000 + i * 20, 20, 10))),
  ];
  const long = replayHint((await run(rows(200))).led), short = replayHint((await run(rows(2))).led);
  assert.ok(long.net[0] > 0 && long.net[1] > long.net[0]);
  assert.ok(short.net[0] < 0);
  assert.equal(replayHint((await run([human(0, 'раз'), reply(0, 'a', usage(0, 20000, 10))])).led), null);
});
