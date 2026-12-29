#!/usr/bin/env node
// Единственная точка входа хуков. Любая ошибка означает тихий выход с кодом 0.
try {
  const dir = process.env.CLAUDE_PLUGIN_DATA;
  const { readConfig, firstTime, record } = await import('../lib/state.mjs');
  const cfg = dir ? readConfig(dir) : { mode: 'off' };
  if (cfg.mode !== 'off' && cfg.guards.clearHint) {
    const parts = [];
    for await (const c of process.stdin) parts.push(c);
    const input = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (input.hook_event_name === 'UserPromptSubmit' && !input.agent_id && input.session_id) {
      const { contextBounds } = await import('../lib/tail.mjs');
      const { clearHint } = await import('../lib/guards.mjs');
      const hint = clearHint({ prompt: input.prompt, now: Date.now(), ...contextBounds(input.transcript_path) });
      if (hint && firstTime(dir, input.session_id, 'clearHint')) {
        record(dir, { t: new Date().toISOString(), guard: 'clearHint', mode: cfg.mode, ...hint.event });
        // systemMessage видит только человек: в контекст модели не попадает ни токена.
        if (cfg.mode === 'on') process.stdout.write(JSON.stringify({ systemMessage: hint.message }));
      }
    }
  }
} catch { /* молчим */ }
process.exitCode = 0;
