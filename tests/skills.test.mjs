import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp } from './helpers.mjs';

const root = fileURLToPath(new URL('../plugin', import.meta.url));
const skill = (n) => fs.readFileSync(path.join(root, 'skills', n, 'SKILL.md'), 'utf8');

test('скиллы: пять, только вручную, скрипты на месте', () => {
  assert.deepEqual(fs.readdirSync(path.join(root, 'skills')).sort(), ['audit', 'bench', 'docs', 'off', 'split']);
  for (const n of ['audit', 'bench', 'docs', 'off', 'split']) {
    const s = skill(n);
    assert.match(s, /^---\r?\n[\s\S]*?disable-model-invocation: true[\s\S]*?\r?\n---/, n);
    for (const m of s.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./]+)/g)) assert.ok(fs.existsSync(path.join(root, m[1])), m[1]);
  }
});

test('плагин без сети, MCP, зависимостей и агентов', () => {
  for (const f of ['.mcp.json', 'package.json', 'agents', 'commands']) assert.ok(!fs.existsSync(path.join(root, f)), f);
  const code = fs.readdirSync(root, { recursive: true }).filter((f) => String(f).endsWith('.mjs')).map((f) => [f, fs.readFileSync(path.join(root, String(f)), 'utf8')]);
  assert.ok(code.length > 8);
  for (const [f, t] of code) {
    assert.doesNotMatch(t, /\bfetch\(|node:(https?|net|tls|dgram|dns)\b|WebSocket/, String(f));
    for (const m of t.matchAll(/(?:from|import\()\s*'([^']+)'/g)) assert.match(m[1], /^(node:|\.\.?\/)/, String(f));
  }
});

test('карта проекта: пустая папка, кириллица, node_modules не считается', () => {
  const d = tmp('Мой проект'), run = () => execFileSync('node', [path.join(root, 'scripts/project.mjs')], { cwd: d, encoding: 'utf8' });
  assert.match(run(), /пустая/);
  fs.mkdirSync(path.join(d, 'src')); fs.mkdirSync(path.join(d, 'node_modules'));
  fs.writeFileSync(path.join(d, 'src', 'а.js'), ''); fs.writeFileSync(path.join(d, 'PROGRESS.md'), 'раз\nдва');
  fs.writeFileSync(path.join(d, 'package.json'), '{"scripts":{"dev":"x"}}');
  const out = run();
  assert.match(out, /src\/ \(файлов: 1\)/);
  assert.match(out, /PROGRESS\.md: строк 2/);
  assert.match(out, /npm run: dev/);
  assert.doesNotMatch(out, /node_modules/);
});
