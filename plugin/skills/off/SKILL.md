---
name: off
description: Выключает все защиты Token Diet. Можно и обратно, off on, off observe, off status
argument-hint: "[on | observe | status] [promptHint]"
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" *) PowerShell(node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" *)
---

Переключатель уже сработал, его ответ:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" "${CLAUDE_PLUGIN_DATA}" "$ARGUMENTS"`

Передай человеку режим и состояние защит в 1–3 строках по-русски. Если всё выключено, добавь: вернуть наблюдение можно командой `/token-diet:off observe`, включить защиты командой `/token-diet:off on`. Короткий вариант сообщения над строкой ввода включается отдельно: `/token-diet:off on promptHint`, выключается `/token-diet:off off promptHint`. Больше ничего не делай, инструменты не вызывай.
