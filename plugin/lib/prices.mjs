// Официальные цены, доллары за миллион токенов.
// Источник: platform.claude.com/docs/en/about-claude/pricing, сверено 2026-12-29.
// Порядок важен: точные версии стоят раньше общих.
export const PRICES_DATE = '2026-12-29';
const T = (input, w5, w1h, read, output, fast = null) => ({ input, w5, w1h, read, output, fast });
const TABLE = [
  [/(fable|mythos)-5-2/, T(8, 10, 16, 0.2, 40, 2)],
  [/(fable|mythos)-5-1/, T(10, 12.5, 20, 0.25, 50)],
  [/(fable|mythos)-5(?!-\d(?!\d))/, T(10, 12.5, 20, 1, 50)],
  [/opus-5-[56]/, T(4, 5, 8, 0.2, 20, 2)],
  [/opus-5(?!-\d(?!\d))/, T(5, 6.25, 10, 0.5, 25, 2)],
  [/opus-4-[5678]/, T(5, 6.25, 10, 0.5, 25)],
  [/opus-4(-1)?(?!-\d(?!\d))/, T(15, 18.75, 30, 1.5, 75)],
  [/sonnet-5-[56]/, T(2, 2.5, 4, 0.1, 10)],
  [/sonnet-5(?!-\d(?!\d))/, T(2, 2.5, 4, 0.2, 10)],
  [/sonnet-4/, T(3, 3.75, 6, 0.3, 15)],
  [/haiku-4-5/, T(1, 1.25, 2, 0.1, 5)],
];
const HAIKU55 = [T(0.1, 0.125, 0.2, 0.01, 0.5), T(0.5, 0.625, 1, 0.05, 2.5)];

/** Цена для модели или null, если модель неизвестна (тогда её не выдумываем). */
export function priceFor(model, promptTokens = 0, { speed, geo } = {}) {
  const id = String(model || '');
  let p = /haiku-5-5/.test(id)
    ? HAIKU55[promptTokens > 100000 ? 1 : 0]
    : TABLE.find(([re]) => re.test(id))?.[1];
  if (!p) return null;
  const k = (speed === 'fast' && p.fast ? p.fast : 1) * (geo === 'us' ? 1.1 : 1);
  return { input: p.input * k, w5: p.w5 * k, w1h: p.w1h * k, read: p.read * k, output: p.output * k };
}

/** Раскладывает usage одного ответа на четыре вида токенов и доллары. */
export function costOf(model, usage) {
  const input = usage.input_tokens || 0;
  const write = usage.cache_creation_input_tokens || 0;
  const read = usage.cache_read_input_tokens || 0;
  const output = usage.output_tokens || 0;
  const w1h = Math.min(write, usage.cache_creation?.ephemeral_1h_input_tokens || 0);
  const w5 = write - w1h;
  const prompt = input + write + read;
  const p = priceFor(model, prompt, { speed: usage.speed, geo: usage.inference_geo });
  const m = 1e6;
  const usd = p && {
    input: (input * p.input) / m,
    write: (w5 * p.w5 + w1h * p.w1h) / m,
    read: (read * p.read) / m,
    output: (output * p.output) / m,
  };
  return {
    tokens: { input, write, read, output }, prompt, w1h, usd,
    total: usd ? usd.input + usd.write + usd.read + usd.output : 0,
    rate: p && {
      input: p.input / m, read: p.read / m, output: p.output / m,
      write: write ? (w5 * p.w5 + w1h * p.w1h) / m / write : p.w5 / m,
    },
  };
}
