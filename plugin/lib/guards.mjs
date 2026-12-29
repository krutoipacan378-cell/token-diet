// Защиты. Здесь только то, что лечит утечки от 5% расхода по аудиту.
import { saysNewTask } from './classify.mjs';

/** Насколько чат должен вырасти сверх стартового веса, чтобы /clear окупился. */
export const HINT_GROWTH = 60000;
/** Основной чат на подписке держит кэш час (docs: prompt-caching, Cache lifetime). */
export const HINT_IDLE = 3600000;

const k = (n) => Math.round(n / 1000);
const pause = (ms) => (ms >= 1728e5 ? `${Math.round(ms / 864e5)} дн.` : `${Math.round(ms / 36e5)} ч`);

/**
 * Подсказка про /clear. null, если сказать нечего.
 * @param {{prompt:string, now:number, last:{prompt:number,t:number}|null, start:number|null}} x
 */
export function clearHint({ prompt, now, last, start }) {
  const p = String(prompt || '').trim();
  // Команды и служебные сообщения (задачи по расписанию, отчёты сабагентов) пропускаем.
  if (!p || /^[/!<]/.test(p) && !/^<pasted_content/.test(p)) return null;
  if (!last || !start) return null;
  const growth = last.prompt - start, idle = last.t ? now - last.t : 0;
  if (growth < HINT_GROWTH) return null;
  const said = saysNewTask(p), cold = idle > HINT_IDLE;
  if (!said && !cold) return null;
  const why = cold ? `Перерыв ${pause(idle)}, кэш остыл: старая переписка (${k(growth)} тыс. токенов) записывается заново.`
    : `Старая переписка весит ${k(growth)} тыс. токенов и пойдёт с каждым новым запросом.`;
  return {
    event: { growth: Math.round(growth), idle: Math.round(idle / 60000), said, cold },
    message: `Token Diet: ${why} Если это новая задача, остановите ответ, наберите /clear и отправьте её снова. Если продолжаете старую, ничего не делайте.`,
  };
}
