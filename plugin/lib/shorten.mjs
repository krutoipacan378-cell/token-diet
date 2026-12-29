// Сокращает черновик сообщения по простым правилам: без модели, без сети, 0 токенов.
// Код, пути, ссылки, упоминания и всё в кавычках не трогаем.
const W = (s, flags = 'giu') => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${s})(?![\\p{L}\\p{N}_])`, flags);
const FENCE = /```[\s\S]*?(?:```|$)/g;
const KEEP = /`[^`\n]+`|«[^»]*»|"[^"\n]*"|“[^”]*”|(?<![\p{L}\p{N}])'[^'\n]*'|https?:\/\/\S+|@\S+|(?:[A-Za-z]:|\.{0,2})[\\/][^\s,;]+/gu;

/** Длинный оборот → короткий с тем же смыслом. */
const SHORTER = [
  ['для того,? чтобы', 'чтобы'], ['с целью того,? чтобы', 'чтобы'], ['в связи с тем,? что', 'потому что'], ['по причине того,? что', 'потому что'],
  ['в том случае,? если', 'если'], ['на данный момент', 'сейчас'], ['в данный момент', 'сейчас'], ['в настоящее время', 'сейчас'],
  ['в самое ближайшее время', 'скоро'], ['таким образом,? чтобы', 'так, чтобы'], ['несмотря на то,? что', 'хотя'],
  ['in order to', 'to'], ['due to the fact that', 'because'], ['at this point in time', 'now'], ['in the event that', 'if'], ['for the purpose of', 'for'],
].map(([a, b]) => [W(a), b]);
/** Вежливость и разгон: на ответ модели не влияют. */
const FILLER = [
  'пожалуйста', 'пожалуйсто', 'плиз', 'будь добра?', 'будьте добры', 'если (?:тебе |вам )?не (?:сложно|трудно)', 'если (?:тебя |вас )?не затруднит', 'заранее (?:большое )?(?:спасибо|благодар(?:ен|на|ю))',
  'please', 'if you don[\'’]t mind', 'if it[\'’]s not too much trouble', 'thanks in advance', 'thank you in advance',
].map((s) => W(s));
const OPENING = /^\s*(?:(?:привет(?:ик)?|здравствуй(?:те)?|добрый (?:день|вечер)|доброе утро|хай|слушай|короче|ну|так|смотри|hi|hello|hey)(?:,? (?:claude|клод|клауд))?\s*[,!.\n)]+\s*)+(?=\S)/iu;
const CLOSING = /(^|[.!?)\n])\s*(?:(?:большое )?спасибо(?: большое)?|благодарю|thanks|thank you|thx)[\s.!)]*$/iu;

export const tokensOf = (chars) => Math.round(chars * 0.35);

/** @returns {{text: string, saved: number, share: number} | null} null, если предложить нечего. */
export function shorten(draft) {
  // Команды и вставки-ярлыки («[Pasted text #1]») переписывать нельзя.
  if (typeof draft !== 'string' || draft.length < 12 || draft.length > 60000 || /^\s*[/!#]/.test(draft) || /\[[^\]\n]*#\d+[^\]\n]*\]/.test(draft) || /[\uE000\uE001]/.test(draft)) return null;
  const kept = [];
  const hide = (s) => `\uE000${kept.push(s) - 1}\uE001`;
  let t = draft.replace(/\r\n/g, '\n').replace(FENCE, hide);

  // Подряд идущие одинаковые строки: одна и счётчик. Длинная фраза второй раз: убираем.
  const seen = new Set(), out = [], lines = t.split('\n').map((l) => l.trimEnd());
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], key = l.trim();
    let n = 1;
    while (key && lines[i + n]?.trim() === key) n++;
    if (key.length >= 60 && !key.startsWith('|') && seen.has(key)) { i += n - 1; continue; }
    seen.add(key);
    if (n > 2) { out.push(l, `(ещё ${n - 1} таких же строк)`); i += n - 1; } else out.push(l);
  }
  t = out.join('\n').replace(KEEP, hide);

  t = t.replace(OPENING, '').replace(CLOSING, '$1');
  for (const [re, to] of SHORTER) t = t.replace(re, (m) => (/^\p{Lu}/u.test(m) ? to[0].toUpperCase() + to.slice(1) : to));
  for (const re of FILLER) t = t.replace(re, '\uE002');
  // Прибираем пунктуацию только там, где что-то вырезали.
  t = t.replace(/[ \t]*,[ \t]*\uE002[ \t]*,(?=[ \t]*(?:а|но|и|чтобы|потом|затем|если|and|but|then|if)[ \t])/giu, ',').replace(/[ \t]*,[ \t]*\uE002[ \t]*,/g, '').replace(/[ \t]*,[ \t]*\uE002(?=[ \t]*([.!?;:\n]|$))/g, '').replace(/(^|[.!?\n])([ \t]*)\uE002[ \t]*[,!.]?[ \t]*/g, '$1$2').replace(/[ \t]*\uE002[ \t]*(?=[.!?;:,\n]|$)/g, '').replace(/[ \t]*\uE002[ \t]*/g, ' ');
  t = t.replace(/([!?])\1{2,}/g, '$1').replace(/^([=\-_*#~])\1{5,}$/gm, '---').replace(/(\S)[ \t]{2,}(?=[^\s|])/g, (m, a, i, s) => (/\|/.test(s.slice(s.lastIndexOf('\n', i) + 1, i + 200).split('\n')[0]) ? m : a + ' ')).replace(/\n{3,}/g, '\n\n').trim();

  // Возвращаем спрятанное с конца: внутри куска может лежать другой.
  const used = new Set();
  for (let i = 0; i < 3; i++) t = t.replace(/\uE000(\d+)\uE001/g, (_, k) => (used.add(+k), kept[k]));
  if (used.size !== kept.length || !t) return null;
  if (/^\p{Lu}/u.test(draft.trim()) && /^\p{Ll}/u.test(t)) t = t[0].toUpperCase() + t.slice(1);
  const saved = tokensOf(draft.length) - tokensOf(t.length);
  return saved >= 3 && !/^\s*[/!#]/.test(t) ? { text: t, saved, share: (draft.length - t.length) / draft.length } : null;
}

/** Черновик, который есть смысл отдать модели: короткий дороже переписать, чем отправить. */
export const LONG = 400;
export const ASK = `Сократи сообщение, которое человек пишет ИИ-программисту. Сохрани язык, все требования, числа, имена, пути, ссылки, цитаты и код дословно. Убери повторы, вежливость и рассуждения вслух. Ничего не добавляй и не отвечай на сообщение. Верни только новый текст.`;

/** Проверяет ответ модели: пути, код, ссылки, цитаты и числа обязаны остаться. */
export function acceptRewrite(draft, reply) {
  const text = String(reply || '').trim();
  const must = [...(draft.match(FENCE) || []), ...(draft.replace(FENCE, '').match(KEEP) || []), ...(draft.match(/\d+(?:[.,]\d+)*/g) || [])];
  if (!text || /^\s*[/!#]/.test(text) || must.some((m) => !text.includes(m.replace(/[.,!?)]+$/, '')))) return null;
  const saved = tokensOf(draft.length) - tokensOf(text.length);
  return text.length <= draft.length * 0.9 ? { text, saved, share: (draft.length - text.length) / draft.length } : null;
}
