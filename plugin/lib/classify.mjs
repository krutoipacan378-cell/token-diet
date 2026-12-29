// Правила «что это за файл / команда». Используются и аудитом, и защитами.
const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
export const baseName = (p) => norm(p).split('/').pop();

const LOCK = /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|uv\.lock|pipfile\.lock|cargo\.lock|composer\.lock|gemfile\.lock|go\.sum|flake\.lock)$/;
const BUILD_DIR = /\/(node_modules|dist|build|out|\.next|\.nuxt|\.svelte-kit|coverage|target\/(debug|release)|__pycache__|\.turbo|\.parcel-cache)\//;
const MINIFIED = /(\.min\.(js|css|mjs)|\.bundle\.js|\.map|[-.][0-9a-f]{8,}\.(js|css))$/;
const DATA = /\.(json|jsonl|ndjson|geojson|csv|tsv|xml|sql|har|log)$/;
const CONFIG_JSON = /^(package|tsconfig[\w.-]*|jsconfig|composer|manifest|plugin|marketplace|hooks|settings[\w.-]*|launch|tasks|components|vercel|turbo|nx|deno|biome|angular|app|\.eslintrc|\.prettierrc|\.babelrc)\.json$/;
const DOC = /^(progress|decisions?|readme|changelog|todo|notes?|roadmap|plan|spec|history|journal|status)[\w.-]*\.(md|txt)$/;

/** 'lock' | 'build' | 'minified' | 'data' | null */
export function dataKind(path) {
  const p = norm(path), b = baseName(path);
  if (LOCK.test(b)) return 'lock';
  if (MINIFIED.test(b)) return 'minified';
  if (BUILD_DIR.test(p)) return 'build';
  if (DATA.test(b) && !CONFIG_JSON.test(b)) return 'data';
  return null;
}
export const isProjectDoc = (path) => DOC.test(baseName(path));

// Сначала вырезаем тексты в кавычках: слово «test» в сообщении коммита не делает команду тестом.
const stripQuoted = (c) => c.replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, ' ').replace(/"[^"\n]*"|'[^'\n]*'/g, ' ');
const HEAD = '(?:^|[;&|(]\\s*|\\n\\s*)(?:\\w+=\\S*\\s+)*(?:npx\\s+(?:--yes\\s+|-y\\s+)?|bunx\\s+|pnpm\\s+(?:exec|dlx)\\s+|yarn\\s+|uv\\s+run\\s+|python3?\\s+-m\\s+)?';
const TEST = new RegExp(HEAD + '(?:(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?(?:-\\S+\\s+)*(?:test|t|e2e|check)[\\w:.-]*|vitest|jest|mocha|ava|pytest|unittest|tox|node\\s+(?:\\S+\\s+)*--test|playwright\\s+test|cypress\\s+run|cargo\\s+(?:test|nextest)|go\\s+test|dotnet\\s+test|mvnw?\\s+\\S*test|\\.?/?gradlew?\\s+\\S*test|rspec|phpunit)(?=$|[\\s;&|)])', 'i');
const BUILD = new RegExp(HEAD + '(?:(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?(?:-\\S+\\s+)*(?:build|lint|typecheck|type-check|tsc|ci|install|i|add)[\\w:.-]*|next\\s+build|vite\\s+build|webpack|rollup|tsc|eslint|ruff|mypy|cargo\\s+(?:build|check|clippy)|go\\s+(?:build|vet)|dotnet\\s+build|mvnw?|\\.?/?gradlew?|make|cmake|pip3?\\s+install|docker\\s+build)(?=$|[\\s;&|)])', 'i');

/** 'test' | 'build' | null */
export function commandKind(command) {
  const c = stripQuoted(String(command || ''));
  return TEST.test(c) ? 'test' : BUILD.test(c) ? 'build' : null;
}

/** Файл, который команда целиком печатает (cat x, Get-Content x). Конвейеры и части не считаем. */
export function shellReadsFile(command) {
  const c = String(command || '').trim();
  if (/[|;&>\n]/.test(c)) return null;
  const m = c.match(/^(?:cat|type|bat|Get-Content|gc)\s+(?:-Raw\s+)?(?:"([^"]+)"|'([^']+)'|(\S+))\s*(?:-Raw)?$/i);
  return m ? m[1] || m[2] || m[3] : null;
}

const KINDS = [
  ['просмотр файлов', /^(cat|head|tail|sed|awk|less|bat|type|gc|get-content|nl)$/],
  ['поиск', /^(grep|rg|find|ls|dir|tree|fd|select-string|get-childitem|gci|du|wc)$/],
  ['git', /^(git|gh)$/],
  ['скрипты node/python', /^(node|python3?|py|tsx|deno|bun|ruby|php|perl)$/],
  ['сеть', /^(curl|wget|invoke-webrequest|iwr)$/],
];
/** Грубая категория команды по первой содержательной программе. */
export function shellFamily(command) {
  const c = stripQuoted(String(command || ''));
  for (const part of c.split(/&&|\|\||[;\n|]/)) {
    const w = part.trim().replace(/^(?:\w+=\S*\s+)+/, '').replace(/^(?:timeout\s+\S+|time|sudo|then|do|\{|\()\s+/, '').split(/\s+/)[0]?.toLowerCase();
    if (!w || /^(cd|echo|export|set|mkdir|sleep|rm|cp|mv|for|if|while|done|fi|pushd|printf|\w+=.*|true)$/.test(w)) continue;
    return KINDS.find(([, re]) => re.test(w))?.[0] || 'прочее';
  }
  return 'прочее';
}

/** Имена файлов, похожие на аргументы команды просмотра (cat, sed -n, head ...). */
export function filesInCommand(command) {
  const c = String(command || '').replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, ' ');
  const out = new Set();
  for (const m of c.matchAll(/(?:^|[\s"'=(])((?:[A-Za-z]:)?[\w@~.\/\\\-\u0400-\u04ff\[\]]*\.[A-Za-z][\w]{0,9})(?=$|[\s"';|)&])/g)) out.add(m[1]);
  return [...out].slice(0, 20);
}

const NEW_TASK = /следующ\S*\s+(этап|стади|шаг|часть|задач)|нов(ая|ую)\s+(задач|тем)|друг(ая|ую)\s+задач|next\s+(stage|phase|step|task)|new\s+(task|topic)/i;
/** Пользователь сам сказал, что начинает новое. Угадывать по смыслу не пытаемся. */
export const saysNewTask = (prompt) => NEW_TASK.test(String(prompt || '').slice(0, 300));
