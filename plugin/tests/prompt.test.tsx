// claude plugin test plugin: проверяет полосу над строкой ввода на движке Claude Code.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const BAND = {
  component: 'AbovePrompt',
  requestId: 'band',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const WORDY = 'Привет! Сделай, пожалуйста, кнопку красной. Заранее спасибо!'
const SHORT = 'Сделай кнопку красной.'
const LONG = 'Нужно переделать страницу входа, чтобы она открывалась быстрее и не ломалась на телефоне с узким экраном 360. '.repeat(5).trim() + ' Файл src/login.js.'

function world(on: On, cfg: object | null, reply = '') {
  const w = { box: '', asked: 0, clock: mock.clock(on) }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('fs.read', () => {
    if (!cfg) throw new Error('нет файла')
    return { value: JSON.stringify(cfg) }
  })
  on('prompt.edit', (_, e) => {
    w.box = e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end)
    return { text: w.box, cursor: w.box.length }
  })
  on('prompt.read', () => ({ value: { text: w.box, cursor: w.box.length } }))
  on('prompt.fill', (_, e) => {
    w.box = e.text
    return { isFilled: true }
  })
  on('prompt.submit', (_, e) => {
    w.box = ''
    return { text: e.text }
  })
  on('model.complete', () => {
    w.asked += 1
    return { value: { isAnswered: true, text: reply, usage: { input_tokens: 1, output_tokens: 1 }, model: 'haiku' } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>движок</Text>
  })
  return w
}
const ON = { mode: 'observe', guards: { promptHint: true } }
// prompt.edit движок поднимает сам, в типах теста его нет.
const edit = ($: object, inputText: string) =>
  ($ as { prompt: { edit: (e: object) => Promise<unknown> } }).prompt.edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText })

for (const surface of ['desktop', 'terminal'] as const) {
  test(`${surface}: показывает короткий вариант, заменяет и возвращает`, async ($, on) => {
    const w = world(on, ON)
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    await edit($, WORDY)
    await w.clock.advance(600)
    const ui = await $.ui.mount({ plugin: 'token-diet', ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Сделай/ }))?.text).toBe(SHORT)
    expect(w.box).toBe(WORDY)
    await ui.press({ key: 'use' })
    expect(w.box).toBe(SHORT)
    await ui.press({ key: 'undo' })
    expect(w.box).toBe(WORDY)
    expect(await ui.find({ key: 'use' })).toBeUndefined()
    expect(w.asked).toBe(0)
    await $.prompt.submit({ text: WORDY, wait: false, origin: { kind: 'composer' } })
    await ui.unmount()
  })
}

for (const cfg of [null, { mode: 'observe', guards: {} }, { mode: 'off', guards: { promptHint: true } }]) {
  test(`молчит при настройках ${JSON.stringify(cfg)}`, async ($, on) => {
    const w = world(on, cfg)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await edit($, WORDY + (cfg ? cfg.mode : ''))
    await w.clock.advance(600)
    const ui = await $.ui.mount({ plugin: 'token-diet', ...BAND, surface: 'desktop' })
    expect(await ui.find({ key: 'use' })).toBeUndefined()
    await ui.unmount()
  })
}

test('чужие правки не затирает', async ($, on) => {
  const w = world(on, ON)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await edit($, WORDY)
  await w.clock.advance(600)
  const ui = await $.ui.mount({ plugin: 'token-diet', ...BAND, surface: 'desktop' })
  w.box = 'совсем другой текст'
  await ui.press({ key: 'use' })
  expect(w.box).toBe('совсем другой текст')
  await ui.unmount()
})

for (const [reply, good] of [['Ускорь страницу входа, почини на экране 360. Файл src/login.js.', true], ['Почини вход.', false]] as const) {
  test(`модель только по кнопке, ответ ${good ? 'годится' : 'потерял детали'}`, async ($, on) => {
    const w = world(on, ON, reply)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await edit($, good ? LONG : LONG + ' ')
    await w.clock.advance(600)
    const ui = await $.ui.mount({ plugin: 'token-diet', ...BAND, surface: 'desktop' })
    expect(w.asked).toBe(0)
    await ui.press({ key: 'model' })
    expect(w.asked).toBe(1)
    expect((await ui.find({ key: 'use' })) !== undefined).toBe(good)
    if (!good) expect(await ui.find({ type: 'Text', text: /без потери/ })).toBeDefined()
    await ui.unmount()
  })
}
