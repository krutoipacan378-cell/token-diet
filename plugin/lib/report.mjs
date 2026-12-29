// Человеческий отчёт. Только итоговые числа: ни путей, ни имён проектов, ни текста.
import { PRICES_DATE } from './prices.mjs';

const pct = (x) => (x * 100 >= 9.95 ? (x * 100).toFixed(0) : (x * 100).toFixed(1)).replace('.', ',') + '%';
const usd = (x) => '$' + (x >= 100 ? x.toFixed(0) : x.toFixed(2)).replace('.', ',');
const mln = (x) => (x >= 1e6 ? (x / 1e6).toFixed(1).replace('.', ',') + ' млн' : Math.round(x / 1000) + ' тыс');
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
export const THRESHOLD = 0.05;

export function summarize(a) {
  const u = (k) => a.leaks[k]?.usd || 0, n = (k) => a.leaks[k]?.n || 0, sh = (x) => (a.total ? x / a.total : 0);
  const baseKeys = ['baseSystem', 'baseSkills', 'baseAgents', 'baseMcp', 'baseTools', 'baseClaudeMd', 'baseHooks'];
  const base = baseKeys.reduce((s, k) => s + u(k), 0);
  const plugins = Object.keys(a.leaks).filter((k) => k.startsWith('plugin:')).map((k) => ({ name: /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(k.slice(7)) ? 'коннектор claude.ai' : k.slice(7), usd: u(k), share: sh(u(k)) })).sort((x, y) => y.usd - x.usd);
  const own = new Set(['встроенные и свои', 'computer-use', 'anthropic-skills']);
  const top = plugins.find((p) => !own.has(p.name));
  // fix: сколько из утечки реально может снять автоматическая защита (null: только совет)
  const leaks = [
    { id: 'base', name: 'Постоянный вес: система, скиллы, агенты, MCP', share: sh(base), sure: 'высокая', cure: top ? `Отключить ненужное. Самый тяжёлый плагин: ${top.name}, ${pct(top.share)} расхода` : 'Отключить ненужные плагины и MCP', note: `CLAUDE.md из них всего ${pct(sh(u('baseClaudeMd')))}` },
    { id: 'multitask', name: 'Старый контекст после начала новой задачи', share: sh(u('multitask')), sure: 'средняя', cure: 'Команда /clear между задачами; подсказка от плагина', note: 'верхняя граница: часть старого контекста могла быть нужна', guard: 'clearHint', fix: sh(u('hintCarry')) },
    { id: 'cache', name: 'Сброс кэша', share: sh(u('cache')), sure: 'высокая', cure: 'После паузы больше часа начинать с /clear; не менять модель посреди чата', note: `паузы ${pct(sh(u('cachePause')))}, смена модели ${pct(sh(u('cacheModel')))}, прочее ${pct(sh(u('cache') - u('cachePause') - u('cacheModel')))}. Пересекается со строкой про старый контекст`, guard: 'clearHint' },
    { id: 'images', name: 'Скриншоты и картинки', share: sh(u('images')), sure: 'средняя', cure: 'Просить один скриншот в конце, а не после каждой правки', note: `картинок: ${n('images')}` },
    { id: 'testout', name: 'Длинный вывод тестов и сборки', share: sh(u('testout')), sure: 'средняя', cure: 'Обрезка вывода', note: `обрезка до 4000 знаков сняла бы ${pct(sh(u('testoutOk') + u('testoutFail')))}`, fix: sh(u('testoutOk')) },
    { id: 'reread', name: 'Повторное чтение того же текста', share: sh(u('repeatText')), sure: 'высокая', cure: 'Блокировка повторов', note: `полностью повторных чтений: ${n('repeatFull')}`, fix: sh(u('repeatFull')) },
    { id: 'data', name: 'JSON-данные, lock, сборка, минифицированное', share: sh(u('data')), sure: 'высокая', cure: 'Ограничение чтения', note: `сняло бы ${pct(sh(u('dataSaved')))}`, fix: sh(u('dataSaved')) },
    { id: 'docs', name: 'PROGRESS, DECISIONS, README', share: sh(u('docs')), sure: 'высокая', cure: 'Сжать командой docs', note: `из них больше 8000 знаков: ${pct(sh(u('docsBig')))}` },
    { id: 'bigfile', name: 'Файлы 1000+ строк целиком', share: sh(u('bigfile')), sure: 'средняя', cure: 'Читать по частям', note: 'через терминал число строк в файле не видно' },
    { id: 'loops', name: 'Циклы «правка, ошибка, правка»', share: sh(u('loops')), sure: 'низкая', cure: 'После двух провалов остановиться и описать ошибку', note: 'видны только провалы тестов и сборки' },
  ].sort((x, y) => y.share - x.share);
  return { u, n, sh, base, plugins, leaks };
}

function actions(a, s) {
  const out = [], top = s.plugins.find((p) => !['встроенные и свои', 'computer-use', 'anthropic-skills'].includes(p.name));
  const share = (id) => s.leaks.find((l) => l.id === id).share;
  const start = med(a.startContext);
  if (top && top.share > 0.01) out.push([top.share, `Отключите плагин ${top.name} там, где он не нужен. Он занимает ${pct(top.share)} расхода, ещё не сделав ничего.`]);
  // Обе утечки лечит одно действие, и они пересекаются: берём большую, а не сумму.
  const stale = Math.max(share('multitask'), share('cache'));
  if (stale > 0.02) out.push([stale, `Делайте /clear перед новой задачей и после перерыва дольше часа. Старый контекст и сброс кэша стоят до ${pct(stale)} расхода.`]);
  if (share('images') > 0.02) out.push([share('images'), `Просите меньше скриншотов: одного в конце работы обычно хватает. Сейчас это ${pct(share('images'))}.`]);
  if (share('testout') > 0.02) out.push([share('testout'), `Просите короткий вывод тестов: сейчас он стоит ${pct(share('testout'))}.`]);
  if (share('docs') > 0.02) out.push([share('docs'), `Сожмите PROGRESS и README командой /token-diet:docs: сейчас ${pct(share('docs'))}.`]);
  if (share('data') > 0.02) out.push([share('data'), `Не давайте читать файлы данных целиком: сейчас ${pct(share('data'))}.`]);
  if (!out.length) out.push([0, `Крупных утечек не видно. Стартовый вес чата ${mln(start)} токенов.`]);
  return out.sort((x, y) => y[0] - x[0]).slice(0, 3).map((x) => x[1]);
}

export function renderReport(a, { date = new Date() } = {}) {
  const s = summarize(a), { u, sh } = s, T = a.totals, L = [];
  const avg = (k) => a.startParts.reduce((x, p) => x + p.parts[k], 0) / Math.max(1, a.startParts.length);
  L.push('# Аудит расхода токенов', '',
    `Дата: ${date.toISOString().slice(0, 10)}. Разобрано крупных сессий: ${a.found} (от ${a.minRequests} ответов модели), сабагентов в них: ${a.subs.count}.`,
    `Уникальных ответов: ${T.requests}, повторов из ответвлённых чатов отброшено: ${T.duplicates}. Цены Anthropic на ${PRICES_DATE}.`,
    ...(a.found < a.wanted ? [`Просили ${a.wanted}, но больше чатов такого размера нет: копии и мелкие пропущены.`] : []),
    'Доллары показывают цену по прайсу API. На подписке это не счёт, а мера расхода лимита.', '',
    '## Итог по видам токенов', '', '| Вид | Токены | Цена | Доля |', '|---|---:|---:|---:|');
  for (const [k, name] of [['input', 'Новый ввод без кэша'], ['write', 'Запись кэша'], ['read', 'Чтение кэша'], ['output', 'Вывод']])
    L.push(`| ${name} | ${mln(T.tokens[k] || 0)} | ${usd(T.usd[k] || 0)} | ${pct(sh(T.usd[k] || 0))} |`);
  L.push(`| **Всего** | | **${usd(a.total)}** | 100% |`, '');
  if (T.unpriced) L.push(`Ответов от модели без известной цены: ${T.unpriced}, в доллары они не вошли.`, '');
  L.push('## Утечки', '', 'Строки пересекаются, складывать их нельзя.', '', '| Утечка | Доля расхода | Уверенность | Чем лечить | Пояснение |', '|---|---:|---|---|---|');
  for (const l of s.leaks) L.push(`| ${l.name} | ${pct(l.share)} | ${l.sure} | ${l.cure} | ${l.note} |`);
  L.push('', '## Топ-3 действия', '');
  actions(a, s).forEach((x, i) => L.push(`${i + 1}. ${x}`));
  L.push('', '## Вес чата до первого слова', '', `Обычный чат стартует с ${mln(med(a.startContext))} токенов, самый большой дорос до ${mln(Math.max(0, ...a.maxContext))}.`, '',
    '| Часть | Токенов в среднем |', '|---|---:|');
  for (const [k, name] of [['system', 'Системный промт и инструменты'], ['skills', 'Список скиллов'], ['agents', 'Список агентов'], ['mcp', 'Инструкции MCP'], ['tools', 'Имена отложенных инструментов'], ['claudeMd', 'CLAUDE.md и память'], ['hooks', 'Вставки хуков'], ['other', 'Первое сообщение и прочее']])
    L.push(`| ${name} | ${Math.round(avg(k))} |`);
  L.push('', 'По плагинам и MCP (доля расхода за всё время):', '');
  for (const p of s.plugins.slice(0, 8)) L.push(`- ${p.name}: ${pct(p.share)}`);
  L.push('', '## Сабагенты', '');
  if (a.subs.count) L.push(`Цена: ${usd(a.subs.usd)}, это ${pct(sh(a.subs.usd))} расхода. Прочитали ${mln(a.subs.absorbed)} токенов, последние ответы заняли ${mln(a.subs.returned)}.`, 'Основной чат они разгрузили, но была ли работа полезной, по логам не видно.');
  else L.push('Сабагентов в этих сессиях не было.');
  const code = ['shell:просмотр файлов', 'reads'].reduce((x, k) => x + u(k), 0);
  L.push('', '## Что не утечка, но стоит дорого', '',
    `- Ответы модели (код, команды, рассуждения): ${pct(sh(T.usd.output || 0))}. Из них рассуждения: ${pct(sh(u('outThinking')))}.`,
    `- Хранение этих же ответов в контексте: ${pct(sh(u('carryOutput')))}.`,
    `- Просмотр кода через Read и терминал: ${pct(sh(code))}.`,
    `- Запись кэша сразу после автосжатия: ${pct(sh(u('compact')))}.`, '',
    '## Чего в логах не видно', '',
    '- Цена самого автосжатия и мелких служебных запросов: их usage в журнал не пишется.',
    '- Где на самом деле кончилась одна задача и началась другая. Граница угадана: слова «следующий этап», длинное сообщение или пауза больше часа.',
    '- Была ли польза от сабагентов и от старого контекста.',
    '- Точный размер каждой картинки и отдельного куска текста. Известен прирост на шаг, внутри шага он поделён по длине.',
    '- Инструменты MCP внутри системного блока: их вес не отделить от системного промта.',
    `- Неопознанный остаток: ${pct(sh(u('unknown')))}.`);
  return L.join('\n') + '\n';
}

/** Коротко для чата: столько же смысла, меньше токенов. */
export function renderBrief(a) {
  const s = summarize(a), T = a.totals.usd, p = (k) => pct(s.sh(T[k] || 0));
  return [
    `Сессий: ${a.found}, ответов: ${a.totals.requests}, цена по прайсу API: ${usd(a.total)}`,
    `Запись кэша ${p('write')}, чтение кэша ${p('read')}, вывод ${p('output')}, новый ввод ${p('input')}`,
    `Старт чата: ${mln(med(a.startContext))} токенов. Сабагенты: ${pct(s.sh(a.subs.usd))}`,
    'Утечки (пересекаются):', ...s.leaks.map((l) => `- ${l.name}: ${pct(l.share)}, уверенность ${l.sure}`),
    'Топ-3 действия:', ...actions(a, s).map((x, i) => `${i + 1}. ${x}`),
  ].join('\n');
}
