import test from 'node:test';
import assert from 'node:assert/strict';
import { shorten, acceptRewrite } from '../plugin/lib/shorten.mjs';

const s = (t) => shorten(t)?.text ?? null;
test('убирает вежливость и длинные обороты', () => {
  assert.equal(s('Привет! Сделай, пожалуйста, кнопку красной. Заранее спасибо!'), 'Сделай кнопку красной.');
  assert.equal(s('Пожалуйста, исправь ошибку в файле src/a.js'), 'Исправь ошибку в файле src/a.js');
  assert.equal(s('Проверь файл, пожалуйста, а потом запусти тесты'), 'Проверь файл, а потом запусти тесты');
  assert.equal(s('Ну, короче, для того чтобы сайт открывался, почини его, если не сложно'), 'Чтобы сайт открывался, почини его');
  assert.equal(s('Please fix the login page in order to pass the tests, thanks in advance'), 'Fix the login page to pass the tests');
});
test('не трогает код, кавычки, пути, таблицы и команды', () => {
  assert.equal(s('Добавь на сайт текст «пожалуйста, подождите» и таймер, пожалуйста'), 'Добавь на сайт текст «пожалуйста, подождите» и таймер');
  const code = '```\nprint("please")   # пожалуйста\n\n\n\n```';
  assert.ok(s(`Пожалуйста, почини этот код, если не сложно:\n${code}`).includes(code));
  assert.equal(s('/clear пожалуйста сделай это'), null);
  assert.equal(s('Почини, пожалуйста, [Pasted text #1 +20 lines]'), null);
  assert.ok(s('| a   | b   |\n| 1   | 2   |\nпожалуйста, проверь таблицу').startsWith('| a   | b   |\n| 1   | 2   |'));
});
test('не меняет смысл похожих слов', () => {
  for (const t of ['напиши письмо со словом спасибо', 'Привет мир должен печататься в консоли', 'Сделай текст короче и проще, так лучше', 'Почини кнопку на главной странице']) assert.equal(s(t), null, t);
});
test('сворачивает повторы строк', () => {
  assert.equal(s('Вот вывод:\nошибка: нет сети\nошибка: нет сети\nошибка: нет сети\nошибка: нет сети\nошибка: нет сети\nпочини'), 'Вот вывод:\nошибка: нет сети\n(ещё 4 таких же строк)\nпочини');
});
test('повторный проход ничего не портит, на пустом и огромном молчит', () => {
  const r = s('Привет! Сделай, пожалуйста, кнопку красной. Спасибо');
  assert.equal(s(r), null);
  for (const t of ['', '   ', undefined, 'а'.repeat(70000)]) assert.equal(shorten(t), null);
  const t0 = Date.now(); shorten(('слово, ' + '"'.repeat(3) + ' /a/b ').repeat(4000)); assert.ok(Date.now() - t0 < 500);
});
test('ответ модели без пути, числа или кода отбрасывается', () => {
  const d = 'Открой src/a.js и поменяй там ширину на 360, потому что сейчас всё очень плохо выглядит на телефоне';
  assert.ok(acceptRewrite(d, 'В src/a.js поставь ширину 360'));
  for (const bad of ['В src/a.js поменяй ширину', 'Поставь ширину 360', '', d, '/clear src/a.js 360']) assert.equal(acceptRewrite(d, bad), null, bad);
});
