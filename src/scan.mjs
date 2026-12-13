/**
 * Reference scanners: find every place the code *reads* an environment
 * variable. Table-driven so adding a language is one object.
 *
 * Each entry is { lang, exts, patterns: [RegExp...] } where every pattern has
 * exactly one capture group holding the variable name.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, extname, basename } from 'node:path';

export const SCANNERS = [
  {
    lang: 'js',
    exts: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.astro'],
    patterns: [
      /\bprocess\.env\.([A-Z_][A-Z0-9_]*)\b/g,
      /\bprocess\.env\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
      /\bimport\.meta\.env\.([A-Z_][A-Z0-9_]*)\b/g,
      /\bDeno\.env\.get\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
      /\bbun\.env\.([A-Z_][A-Z0-9_]*)\b/g,
    ],
  },
  {
    lang: 'python',
    exts: ['.py', '.pyi'],
    patterns: [
      /\bos\.environ\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
      /\bos\.environ\.get\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
      /\bos\.getenv\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
      /\benv\.str\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,   // pydantic-settings
    ],
  },
  {
    lang: 'go',
    exts: ['.go'],
    patterns: [
      /\bos\.Getenv\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
      /\bos\.LookupEnv\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
    ],
  },
  {
    lang: 'rust',
    exts: ['.rs'],
    patterns: [
      /\benv::var\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
      /\bstd::env::var\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
    ],
  },
  {
    lang: 'ruby',
    exts: ['.rb', '.rake'],
    patterns: [
      /\bENV\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
      /\bENV\.fetch\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
    ],
  },
  {
    lang: 'php',
    exts: ['.php'],
    patterns: [
      /\benv\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
      /\$_ENV\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
      /\$_SERVER\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
    ],
  },
  {
    lang: 'java',
    exts: ['.java', '.kt', '.kts', '.scala', '.groovy'],
    patterns: [
      /\bSystem\.getenv\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
      /\bSystem\.getProperty\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
    ],
  },
  {
    lang: 'csharp',
    exts: ['.cs', '.fs'],
    patterns: [
      /\bEnvironment\.GetEnvironmentVariable\(\s*"([A-Z_][A-Z0-9_]*)"\s*\)/g,
    ],
  },
  {
    lang: 'shell',
    exts: ['.sh', '.bash', '.zsh', '.ps1'],
    patterns: [
      /\$\{([A-Z_][A-Z0-9_]{2,})\}/g,
      /(?<![$\w])\$([A-Z_][A-Z0-9_]{2,})\b/g,
    ],
  },
];

/** Variables that every runtime or platform provides — never worth flagging. */
export const BUILTIN = new Set([
  'PATH', 'HOME', 'USER', 'PWD', 'SHELL', 'LANG', 'LC_ALL', 'TERM', 'TZ', 'TMPDIR', 'TEMP', 'TMP',
  'HOSTNAME', 'HOST', 'OSTYPE', 'RANDOM', 'SECONDS', 'LINENO', 'IFS', 'PPID', 'UID', 'EUID',
  'NODE_ENV', 'NODE_OPTIONS', 'NODE_PATH',
  'CI', 'GITHUB_ACTIONS', 'GITHUB_WORKSPACE', 'GITHUB_SHA', 'GITHUB_REF', 'GITHUB_EVENT_NAME',
  'GITHUB_REPOSITORY', 'GITHUB_ACTOR', 'GITHUB_BASE_REF', 'GITHUB_HEAD_REF', 'RUNNER_OS', 'RUNNER_TEMP',
  'GITLAB_CI', 'VERCEL', 'NETLIFY', 'PORT', 'DEBUG', 'TZ',
  'PYTHONPATH', 'PYTHONUNBUFFERED', 'VIRTUAL_ENV',
  'JAVA_HOME', 'GOPATH', 'GOROOT', 'CARGO_HOME', 'RUSTUP_HOME',
]);

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'target', '.venv', 'venv',
  '__pycache__', '.next', '.nuxt', 'coverage', '.turbo', 'vendor', '.idea', '.vscode',
]);

export async function collectFiles(root, { maxFiles = 8000, maxBytes = 4_000_000 } = {}) {
  const files = [];
  async function walk(dir, depth) {
    if (files.length >= maxFiles || depth > 8) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= maxFiles) return;
      if (SKIP_DIRS.has(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!e.isFile()) continue;
      files.push({ path: full, size: 0 });
    }
  }
  await walk(root, 0);
  return files;
}

/** Strip line comments so `// process.env.FOO` does not count as a read. */
function stripComments(text, lang) {
  if (['shell', 'python', 'ruby'].includes(lang)) {
    return text.replace(/(^|[^:\\])(#[^\n]*)/g, (m, pre) => pre);
  }
  return text.replace(/(^|[^:])\/\/[^\n]*/g, (m, pre) => pre);
}

/**
 * Scan one file. Returns refs found plus a `dynamic` flag when the file does
 * something we cannot resolve statically (e.g. `process.env[name]`).
 */
export function scanText(text, file, lang) {
  const refs = [];
  const scanner = SCANNERS.find((s) => s.lang === lang);
  if (!scanner) return { refs, dynamic: false };
  const body = stripComments(text, lang);
  const lines = body.split('\n');
  let dynamic = false;

  if (lang === 'js' && /\bprocess\.env\[[^\s'"]/.test(body)) dynamic = true;
  if (lang === 'python' && /\bos\.environ\[[^\s'"]/.test(body)) dynamic = true;

  for (let i = 0; i < lines.length; i++) {
    for (const re of scanner.patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(lines[i])) !== null) {
        const name = m[1];
        if (!name || !/^[A-Z_][A-Z0-9_]*$/.test(name)) continue;
        refs.push({ name, file, line: i + 1, lang });
      }
    }
  }
  return { refs, dynamic };
}

export async function scanRepo(root) {
  const files = await collectFiles(root);
  const byExt = new Map();
  for (const s of SCANNERS) for (const e of s.exts) byExt.set(e, s.lang);

  const refs = [];
  const dynamicFiles = [];
  const scanned = [];
  for (const f of files) {
    const lang = byExt.get(extname(f.path).toLowerCase());
    if (!lang) continue;
    let text;
    try { text = await readFile(f.path, 'utf8'); } catch { continue; }
    if (text.length > 4_000_000) continue;
    if (text.includes('\u0000')) continue;
    scanned.push(f.path);
    const { refs: r, dynamic } = scanText(text, f.path, lang);
    refs.push(...r);
    if (dynamic) dynamicFiles.push(f.path);
  }
  return { refs, dynamicFiles, scanned };
}

export { basename };
