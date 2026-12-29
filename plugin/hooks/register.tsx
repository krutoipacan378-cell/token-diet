// Полоса над строкой ввода: короткий вариант того, что вы сейчас пишете.
// Правила бесплатны. Модель вызывается только по нажатию кнопки.
import type { EngineInterface, Register } from 'claude-code'

import { ASK, LONG, acceptRewrite, shorten, tokensOf } from '../lib/shorten.mjs'
import type { Variant } from '../lib/shorten.mjs'

const DEFAULT_ON = false
const PAUSE_MS = 500
const PREVIEW = 320

let draft = ''
let edits = 0
let variant: Variant | null = null
let undo: { from: string; to: string; saved: number } | null = null
let isHidden = false
let note = ''
let isBusy = false
let isOn = DEFAULT_ON

async function loadConfig($: EngineInterface) {
  try {
    const { CLAUDE_PLUGIN_DATA: dir } = await $.process.hookEnv()
    const cfg = JSON.parse(await $.fs.read(`${dir}/config.json`))
    isOn = cfg.mode !== 'off' && (cfg.guards?.promptHint ?? DEFAULT_ON) === true
  } catch {
    isOn = DEFAULT_ON
  }
}

// Считаем после паузы в наборе, чтобы не тормозить клавиши.
function onDraft($: EngineInterface, text: string) {
  if (text === draft) return
  const hadRow = variant !== null || undo !== null || note !== '' || draft.length >= LONG
  draft = text
  variant = null
  note = ''
  if (undo && text !== undo.to) undo = null
  if (text === '') isHidden = false
  const mine = ++edits
  if (hadRow) $.ui.invalidate('ui.render')
  if (text === '') return
  $.clock.after(PAUSE_MS, async () => {
    if (mine !== edits) return
    await loadConfig($)
    if (mine !== edits || !isOn) return
    if (!undo) variant = shorten(text)
    $.ui.invalidate('ui.render')
  })
}

async function replace($: EngineInterface, from: string, next: Variant) {
  const box = await $.prompt.read()
  // Пока человек нажимал, текст мог измениться: чужие правки не затираем.
  if (box.text !== from) return onDraft($, box.text)
  undo = { from, to: next.text, saved: next.saved }
  const done = await $.prompt.fill({ text: next.text })
  if (!done.isFilled) {
    undo = null
    note = 'Не получилось заменить текст, он остался прежним.'
  } else {
    draft = next.text
    edits += 1
    variant = null
  }
  $.ui.invalidate('ui.render')
}

async function askModel($: EngineInterface, from: string) {
  if (isBusy) return
  isBusy = true
  note = ''
  $.ui.invalidate('ui.render')
  try {
    const r = await $.model.complete({ model: 'haiku', system: ASK, prompt: `<сообщение>\n${from}\n</сообщение>`, maxTokens: 8000, timeoutMs: 60000 })
    if (draft !== from) return
    const ok = r.isAnswered ? acceptRewrite(from, r.text.replace(/<\/?сообщение>/g, '')) : null
    if (ok) variant = ok
    else note = r.isAnswered ? 'Короче без потери деталей не вышло.' : 'Haiku не ответил, текст остался прежним.'
  } catch {
    if (draft === from) note = 'Haiku не ответил, текст остался прежним.'
  } finally {
    isBusy = false
    $.ui.invalidate('ui.render')
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await loadConfig($)
    return r
  })

  on('prompt.edit', async ($, e, next) => {
    const r = await next(e)
    onDraft($, r.text)
    return r
  })

  // Сообщение ушло: полоса больше не нужна.
  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    const left = e.text.trim() === draft.trim() ? '' : (await $.prompt.read()).text
    onDraft($, left)
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    const from = draft
    const long = from.length >= LONG && !/^\s*[/!#]/.test(from) && !/\[[^\]\n]*#\d+[^\]\n]*\]/.test(from)
    if (!isOn || e.props.hasSurvey || from === '' || isHidden || !(variant || undo || note || long)) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const hide = (
      <Button
        key="hide"
        label="Скрыть"
        onPress={() => {
          isHidden = true
          $.ui.invalidate('ui.render')
        }}
      />
    )

    if (undo) {
      const back = undo
      return (
        <Box gap="sm">
          <Text dimColor>Заменено, короче на ~{back.saved} токенов</Text>
          <Button
            key="undo"
            label="Вернуть как было"
            onPress={async () => {
              const box = await $.prompt.read()
              if (box.text !== back.to) return onDraft($, box.text)
              const done = await $.prompt.fill({ text: back.from })
              if (!done.isFilled) return
              undo = null
              draft = back.from
              isHidden = true
              edits += 1
              $.ui.invalidate('ui.render')
            }}
          />
        </Box>
      )
    }

    const model = long && (
      <Button key="model" label={isBusy ? 'Haiku думает…' : 'Сжать через Haiku'} onPress={() => void askModel($, from)} />
    )

    if (variant) {
      const best = variant
      const preview = best.text.length > PREVIEW ? `${best.text.slice(0, PREVIEW)}…` : best.text
      return (
        <Box flexDirection="column">
          <Text dimColor>
            Короче на ~{best.saved} токенов ({Math.max(1, Math.round(best.share * 100))}%):
          </Text>
          <Text>{preview}</Text>
          <Box gap="sm">
            <Button key="use" label="Заменить" variant="primary" onPress={() => replace($, from, best)} />
            {model}
            {hide}
          </Box>
        </Box>
      )
    }

    return (
      <Box gap="sm">
        <Text dimColor>{note || `Длинное сообщение, ~${tokensOf(from.length)} токенов`}</Text>
        {model}
        {hide}
      </Box>
    )
  })
}
