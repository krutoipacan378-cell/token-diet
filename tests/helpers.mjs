// Выдуманные журналы. Ни одной строки из настоящих чатов здесь нет.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const tmp = (name = 'папка с пробелом') => {
  const d = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'token-diet-')), name);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
export const T0 = Date.parse('2026-01-01T10:00:00Z');
const at = (min) => new Date(T0 + min * 60000).toISOString();
export const usage = (read, write, output, extra = {}) => ({
  input_tokens: 0, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output,
  cache_creation: { ephemeral_1h_input_tokens: write, ephemeral_5m_input_tokens: 0 }, ...extra,
});
export const human = (min, text) => ({ type: 'user', timestamp: at(min), origin: { kind: 'human' }, message: { role: 'user', content: text } });
export const reply = (min, id, u, content = [{ type: 'text', text: 'ок' }], model = 'claude-opus-5-6') => ({
  type: 'assistant', timestamp: at(min), effort: 'high', version: '1', message: { id, model, usage: u, content },
});
export const call = (id, name, input) => ({ type: 'tool_use', id, name, input });
export const result = (min, id, text, extra = {}) => ({
  type: 'user', timestamp: at(min), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: !!extra.err }] }, toolUseResult: extra.tur,
});
export const compact = (min) => ({ type: 'system', subtype: 'compact_boundary', timestamp: at(min), compactMetadata: { trigger: 'auto', preTokens: 1, postTokens: 1 } });
export const writeLog = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
};
export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
