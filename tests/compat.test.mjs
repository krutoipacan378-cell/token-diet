import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findNeighbours, sameAsClearHint, renderCompat } from '../plugin/lib/compat.mjs';
import { tmp } from './helpers.mjs';

const put = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof x === 'string' ? x : JSON.stringify(x)); };
/** Выдуманный профиль: плагин name с хуком event, который запускает script с текстом code. */
function profile(plugins, settings = {}) {
  const dir = tmp('профиль с пробелом'), reg = { version: 2, plugins: {} }, on = {};
  for (const [name, p] of Object.entries(plugins)) {
    const root = path.join(dir, 'plugins/cache/m', name, '1');
    reg.plugins[name + '@m'] = [{ scope: 'user', installPath: root, version: '1' }];
    on[name + '@m'] = p.enabled !== false;
    put(path.join(root, 'scripts/h.js'), p.code || '');
    put(path.join(root, 'hooks/hooks.json'), { hooks: { [p.event]: [{ hooks: [{ type: 'command', command: `node scripts/h.js ${p.tail || ''}` }] }] } });
  }
  put(path.join(dir, 'plugins/installed_plugins.json'), reg);
  put(path.join(dir, 'settings.json'), { enabledPlugins: on, ...settings });
  return (env = {}) => findNeighbours({ dir, project: tmp('проект'), env });
}

test('такая же подсказка у соседа: своя уступает', () => {
  const l = profile({ helper: { event: 'UserPromptSubmit', code: 'say("Run /clear before a new task")' } })();
  assert.equal(sameAsClearHint(l).length, 1);
  assert.match(renderCompat(l), /helper: своя будет молчать/);
});

test('не то же самое: комментарий, путь, /compact по счётчику, выключенный плагин', () => {
  for (const p of [
    { event: 'UserPromptSubmit', code: '// mentions /clear\nrun()' },
    { event: 'UserPromptSubmit', code: 'open("a/b/clear.js")' },
    { event: 'PreToolUse', code: 'say("consider /compact")' },
    { event: 'Stop', code: 'say("/clear")', enabled: false },
  ]) assert.equal(sameAsClearHint(profile({ x: p })()).length, 0, JSON.stringify(p));
});

test('ECC: неактивный профиль хука не считается', () => {
  const run = profile({ ecc: { event: 'UserPromptSubmit', code: 'say("/clear")', tail: 'standard,strict' } });
  assert.equal(sameAsClearHint(run({ ECC_HOOK_PROFILE: 'minimal' })).length, 0);
  assert.equal(sameAsClearHint(run()).length, 1);
  assert.match(renderCompat(run()), /Everything Claude Code/);
});

test('RTK в настройках находится, пустой и битый профиль не роняют', () => {
  const l = profile({}, { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] }] } })();
  assert.match(renderCompat(l), /RTK/);
  const d = tmp(); put(path.join(d, 'settings.json'), '{битый');
  assert.deepEqual(findNeighbours({ dir: d, project: d }).filter((n) => n.kind !== 'MCP'), []);
});
