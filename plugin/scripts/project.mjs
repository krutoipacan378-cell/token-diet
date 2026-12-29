#!/usr/bin/env node
// Краткая карта проекта: папки, документы с размерами, команды. До ~60 строк вывода.
import fs from 'node:fs';
import path from 'node:path';
import { isProjectDoc } from '../lib/classify.mjs';

const root = path.resolve(process.argv[2] || process.cwd());
const SKIP = /^(node_modules|dist|build|out|coverage|target|vendor|venv|__pycache__|\..*)$/i;
const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const count = (d, left = 4) => list(d).reduce((n, e) => n + (e.isDirectory() ? (left && !SKIP.test(e.name) ? count(path.join(d, e.name), left - 1) : 0) : 1), 0);
const clip = (a, n) => (a.length > n ? [...a.slice(0, n), `… и ещё ${a.length - n}`] : a);

const top = list(root), out = [];
const dirs = top.filter((e) => e.isDirectory() && !SKIP.test(e.name));
const files = top.filter((e) => e.isFile()).map((e) => e.name);
if (!dirs.length && !files.length) out.push('Папка проекта пустая.');
if (dirs.length) out.push('Папки:', ...clip(dirs.map((e) => `- ${e.name}/ (файлов: ${count(path.join(root, e.name))})`), 20));
if (files.length) out.push('Файлы в корне: ' + clip(files, 25).join(', '));

const docs = [];
for (const d of ['.', '.claude', 'docs', 'docs/archive']) for (const e of list(path.join(root, d))) {
  if (!e.isFile() || !(isProjectDoc(e.name) || /^(claude(\.local)?|agents)\.md$/i.test(e.name))) continue;
  try {
    const t = fs.readFileSync(path.join(root, d, e.name), 'utf8');
    docs.push(`- ${path.posix.join(d, e.name)}: строк ${t.split('\n').length}, знаков ${t.length}`);
  } catch { /* нет доступа */ }
}
out.push(docs.length ? 'Документы:' : 'Документов (CLAUDE, PROGRESS, SPEC, README) нет.', ...clip(docs, 15));
try {
  const s = Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {});
  if (s.length) out.push('Команды npm run: ' + clip(s, 20).join(', '));
} catch { /* не Node-проект */ }
console.log(out.join('\n'));
