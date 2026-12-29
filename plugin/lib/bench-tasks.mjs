// Три маленькие выдуманные задачи. check не показываем модели: он запускается после.
export const FILES = {
  'package.json': '{ "type": "module", "scripts": { "start": "node cli.mjs" } }\n',
  'stats.mjs': `export function median(list) {
  const s = list.sort();
  return s[Math.floor(s.length / 2)];
}
export const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
`,
  'csv.mjs': `/** Разбирает CSV в массив строк. */
export function parseCsv(text) {
  return text.split('\\n').map((line) => line.split(','));
}
`,
  'cli.mjs': `import { parseCsv } from './csv.mjs';
import { mean } from './stats.mjs';
import fs from 'node:fs';
const rows = parseCsv(fs.readFileSync(process.argv[2], 'utf8').trim());
const col = rows[0].indexOf(process.argv[3]);
console.log(mean(rows.slice(1).map((r) => Number(r[col]))));
`,
};
const T = "import test from 'node:test';import assert from 'node:assert/strict';";
export const TASKS = [
  {
    id: 'ошибка', prompt: 'Новая задача: функция median в stats.mjs иногда даёт неверный ответ. Найди все причины и исправь. Исходный массив менять нельзя, для пустого списка верни NaN.',
    check: `${T}import {median} from './stats.mjs';test('m',()=>{const a=[10,9,2,1];assert.equal(median(a),5.5);assert.deepEqual(a,[10,9,2,1]);assert.equal(median([100,20,3]),20);assert.ok(Number.isNaN(median([])));assert.equal(median([-5]),-5)});`,
  },
  {
    id: 'функция', prompt: 'Новая задача: научи parseCsv в csv.mjs понимать поля в двойных кавычках: внутри могут быть запятые, переводы строк и удвоенные кавычки. Поддержи и \\r\\n. Пустая последняя строка не нужна.',
    check: `${T}import {parseCsv} from './csv.mjs';test('c',()=>{assert.deepEqual(parseCsv('a,b\\r\\n"x,1","he said ""hi"""\\r\\n'),[['a','b'],['x,1','he said "hi"']]);assert.deepEqual(parseCsv('"a\\nb",c\\n,'),[['a\\nb','c'],['','']]);assert.deepEqual(parseCsv('1,2'),[['1','2']])});`,
  },
  {
    id: 'два файла', prompt: 'Новая задача: добавь в cli.mjs необязательный третий аргумент: mean (по умолчанию), max или min. Функции max и min положи в stats.mjs. На неизвестное слово выводи ошибку в stderr и завершайся с кодом 2.',
    check: `${T}import {spawnSync} from 'node:child_process';import fs from 'node:fs';import {max,min} from './stats.mjs';const r=(...a)=>spawnSync(process.execPath,['cli.mjs','t.csv','n',...a],{encoding:'utf8'});test('x',()=>{fs.writeFileSync('t.csv','n,k\\n4,a\\n8,b\\n3,c\\n');assert.equal(max([1,5,2]),5);assert.equal(min([4,1,2]),1);assert.equal(r().stdout.trim(),'5');assert.equal(r('max').stdout.trim(),'8');assert.equal(r('min').stdout.trim(),'3');const b=r('foo');assert.equal(b.status,2);assert.ok(b.stderr.trim())});`,
  },
];

/** Выдуманный журнал поставок: им набиваем «старую переписку». */
export function filler(n, lines = 520) {
  const W = ['склад', 'партия', 'рейс', 'заявка', 'коробка', 'осмотр', 'возврат', 'отгрузка', 'север', 'запад', 'срочно', 'проверено'];
  let x = 7919 * (n + 1);
  const r = (m) => (x = (x * 48271) % 2147483647) % m;
  return Array.from({ length: lines }, (_, i) => `${i + 1}. ${Array.from({ length: 8 }, () => W[r(W.length)]).join(' ')} N${r(99999)}, вес ${r(900)} кг`).join('\n');
}
export const FILLER_FILES = 5;
