// Подделка claude для тестов bench: ничего не тратит, отвечает в формате stream-json.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { usage, reply, writeLog } from './helpers.mjs';

const a = process.argv.slice(2), has = (k) => a.includes(k), val = (k) => a[a.indexOf(k) + 1], say = (o) => fs.writeSync(1, JSON.stringify(o) + '\n');
const prompt = val('-p'), old = has('--resume');
const logOf = (id) => path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'x-token-diet-bench-x', id + '.jsonl');
if (has('--session-id')) {
  const row = (u) => reply(0, 'x' + u.cache_read_input_tokens, u);
  writeLog(logOf(val('--session-id')), [row(usage(0, 20000, 1)), row(usage(100000, 20000, 1))]);
}
if (old && has('--plugin-dir')) {
  const root = val('--plugin-dir');
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/hook.mjs')], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: val('--resume'), transcript_path: logOf(val('--resume')), prompt }), encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_DATA: path.join(process.env.CLAUDE_CONFIG_DIR, 'plugins/data/token-diet-bench-inline') },
  });
  if (r.stdout) { say({ type: 'system', subtype: 'informational', content: 'UserPromptSubmit says: ' + JSON.parse(r.stdout).systemMessage }); setTimeout(() => {}, 20000); }
}
const u = usage(old || has('--session-id') ? 120000 : 20000, 500, 100);
if (/median/.test(prompt)) fs.writeFileSync('stats.mjs', 'export const median=(l)=>{const s=[...l].sort((a,b)=>a-b),i=s.length>>1;return s.length?(s.length%2?s[i]:(s[i-1]+s[i])/2):NaN};');
if (!(old && has('--plugin-dir'))) {
  say({ type: 'assistant', message: { usage: u } });
  say({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: u });
}
