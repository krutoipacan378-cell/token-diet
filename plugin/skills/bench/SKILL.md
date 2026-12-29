---
name: bench
description: Живое сравнение с плагином и без. Тратит токены, сначала показывает расход
argument-hint: "[модель]"
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/bench.mjs") PowerShell(node "${CLAUDE_PLUGIN_ROOT}/scripts/bench.mjs")
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/bench.mjs"`

Пожелание человека по модели (может быть пустым): $ARGUMENTS

1. Покажи расход выше одной-двумя фразами. Если названа другая модель, пересчитай: та же команда с `--model <id>`, без `--yes`. Спроси «Запускать?» и остановись. Сам по себе вызов этой команды согласием не считается.
2. Только после явного «да» запусти в фоне: `node "${CLAUDE_PLUGIN_ROOT}/scripts/bench.mjs" --yes --out "${CLAUDE_PLUGIN_DATA}/bench.json"` (и `--model`, если меняли). Обычно это 15–40 минут.
3. Потом покажи таблицу и вывод скрипта как есть. Разброс не прячь, выводов громче скрипта не делай.
