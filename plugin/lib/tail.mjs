// Быстро достаёт из журнала первый и последний размер контекста, не читая весь файл.
import fs from 'node:fs';

const CHUNK = 1 << 18, MAX = 1 << 25;
const parse = (line) => {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  try {
    const o = JSON.parse(line), u = o.message?.usage;
    if (o.type !== 'assistant' || o.isSidechain || !u || o.message.model === '<synthetic>') return null;
    const prompt = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    return prompt ? { prompt, t: Date.parse(o.timestamp) || 0 } : null;
  } catch { return null; }
};

function scan(fd, size, back) {
  let buf = Buffer.alloc(0), read = 0;
  while (read < Math.min(size, MAX)) {
    const n = Math.min(CHUNK, size - read), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, back ? size - read - n : read);
    read += n;
    buf = back ? Buffer.concat([b, buf]) : Buffer.concat([buf, b]);
    // Крайняя строка может быть обрезана: оставляем её до следующего куска.
    const cut = back ? (read >= size ? 0 : buf.indexOf(10) + 1) : buf.lastIndexOf(10) + 1;
    if (back && read < size && !cut) continue;
    if (!back && !cut) continue;
    const lines = (back ? buf.subarray(cut) : buf.subarray(0, cut)).toString('utf8').split('\n');
    if (back) lines.reverse();
    for (const l of lines) { const r = l && parse(l); if (r) return r; }
    buf = back ? buf.subarray(0, cut) : buf.subarray(cut);
  }
  return null;
}

export function contextBounds(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, last = scan(fd, size, true);
    return { last, start: last ? scan(fd, size, false)?.prompt ?? null : null };
  } catch { return { last: null, start: null }; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
