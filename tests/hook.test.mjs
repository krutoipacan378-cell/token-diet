import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clearHint } from '../plugin/lib/guards.mjs';
import { contextBounds } from '../plugin/lib/tail.mjs';
import { tmp, usage, human, reply, writeLog } from './helpers.mjs';

const src = fileURLToPath(new URL('../plugin', import.meta.url));
const hooks = JSON.parse(fs.readFileSync(path.join(src, 'hooks/hooks.json'), 'utf8')).hooks;

/** Запускает хук ровно так, как описан в hooks.json, из копии в папке с кириллицей и пробелами. */
function setup(mode) {
  const home = tmp('Мои проекты и плагины'), root = path.join(home, 'плагин token diet'), data = path.join(home, 'данные');
  fs.cpSync(src, root, { recursive: true });
  fs.mkdirSync(data);
  if (mode) fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(mode));
  const h = hooks.UserPromptSubmit[0].hooks[0];
  const fire = (input, env = {}) => {
    const r = spawnSync(h.command, h.args.map((a) => a.replaceAll('${CLAUDE_PLUGIN_ROOT}', root)), {
      input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_CONFIG_DIR: path.join(home, 'профиль'), ...env },
    });
    assert.equal(r.status, 0);
    assert.equal(r.stderr, '');
    return r.stdout;
  };
  const log = writeLog(path.join(home, 'чат.jsonl'), [human(0, 'раз'), reply(0, 'a', usage(0, 80000, 5)), reply(1, 'b', usage(80000, 120000, 5))]);
  const input = (session_id, prompt) => ({ hook_event_name: 'UserPromptSubmit', session_id, transcript_path: log, prompt });
  const events = () => { try { return fs.readFileSync(path.join(data, 'events.jsonl'), 'utf8').trim().split('\n').length; } catch { return 0; } };
  return { fire, input, events, data, root };
}
const base = { now: 1e12, last: { prompt: 200000, t: 1e12 - 1000 }, start: 80000 };

test('подсказка: только большой чат и новая задача или долгая пауза', () => {
  assert.ok(clearHint({ ...base, prompt: 'Следующий этап по SPEC.md' }));
  assert.ok(clearHint({ ...base, prompt: 'продолжай', last: { prompt: 200000, t: 1e12 - 2 * 36e5 } }).event.cold);
  assert.equal(clearHint({ ...base, prompt: 'поправь кнопку' }), null);
  assert.equal(clearHint({ ...base, prompt: 'Следующий этап', last: { prompt: 100000, t: 1e12 } }), null);
  assert.equal(clearHint({ ...base, prompt: '/token-diet:audit новая задача' }), null);
  assert.equal(clearHint({ ...base, prompt: '<task-notification>next step' }), null);
  assert.equal(clearHint({ ...base, prompt: 'Новая задача', last: null }), null);
  assert.ok(clearHint({ ...base, prompt: '<pasted_content id="1">\nНовая задача' }));
});

test('размер контекста: длинные строки, сабагенты и заглушки не мешают', () => {
  const big = human(2, 'я'.repeat(700000));
  const f = writeLog(path.join(tmp(), 'x.jsonl'), [
    human(0, 'раз'), big, reply(0, 'a', usage(0, 50000, 5)), big, reply(3, 'b', usage(90000, 1000, 5)), big,
    { ...reply(4, 's', usage(1, 1, 1)), isSidechain: true }, reply(5, 'z', usage(5, 5, 5), [], '<synthetic>'),
  ]);
  const r = contextBounds(f);
  assert.equal(r.start, 50000);
  assert.equal(r.last.prompt, 91000);
  assert.deepEqual(contextBounds('/нет/такого'), { last: null, start: null });
});

test('по умолчанию хук только наблюдает: молчит, но считает', () => {
  const x = setup();
  assert.equal(x.fire(x.input('s1', 'Новая задача')), '');
  assert.equal(x.events(), 1);
  assert.ok(!fs.readFileSync(path.join(x.data, 'events.jsonl'), 'utf8').includes('задача'));
});

test('включённый режим: одна подсказка за сессию, только человеку', () => {
  const x = setup({ mode: 'on' });
  const out = JSON.parse(x.fire(x.input('s1', 'Новая задача')));
  assert.deepEqual(Object.keys(out), ['systemMessage']);
  assert.equal(x.fire(x.input('s1', 'Новая задача')), '');
  assert.notEqual(x.fire(x.input('s2', 'Новая задача')), '');
});

test('выключено целиком или по одной', () => {
  for (const cfg of [{ mode: 'off' }, { mode: 'on', guards: { clearHint: false } }]) {
    const x = setup(cfg);
    assert.equal(x.fire(x.input('s1', 'Новая задача')), '');
    assert.equal(x.events(), 0);
  }
});

test('ошибки не ломают работу: мусор на входе, нет журнала, битые настройки, нет папки данных', () => {
  const x = setup({ mode: 'on' });
  for (const bad of ['', '{', '[]', 'null', '{"hook_event_name":"UserPromptSubmit","session_id":"q"}']) assert.equal(x.fire(bad), '');
  assert.equal(x.fire({ ...x.input('s', 'Новая задача'), transcript_path: 'Z:\\нет' }), '');
  assert.equal(x.fire(x.input('s', 'Новая задача'), { CLAUDE_PLUGIN_DATA: '' }), '');
  fs.writeFileSync(path.join(x.data, 'config.json'), '{сломано');
  assert.equal(x.fire(x.input('s', 'Новая задача')), '');
});

test('переключатель режимов', () => {
  const x = setup();
  const cfg = (...a) => spawnSync('node', [path.join(x.root, 'scripts/config.mjs'), x.data, ...a], { encoding: 'utf8' });
  assert.match(cfg('status').stdout, /только наблюдать/);
  assert.match(cfg('').stdout, /всё выключено[\s\S]*clearHint.*: выключена/);
  assert.match(cfg('включить').stdout, /защиты включены/);
  assert.match(cfg('off clearHint').stdout, /clearHint.*выключена/);
  assert.equal(cfg('удалить всё').status, 1);
  assert.match(cfg('status').stdout, /защиты включены/);
});
