/**
 * Definition sources: where does this project say a variable comes from?
 *
 * .env files are the obvious one. The less obvious — and the ones that actually
 * cause "works on my machine" — are CI configs, docker-compose and k8s
 * manifests, because that is what production really gets.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';

/* --------------------------------------------------------------- dotenv */

export function parseDotenv(text, file) {
  const out = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/^\uFEFF/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    let empty = value === '';
    if (/^(['"]).*\1$/.test(value)) {
      value = value.slice(1, -1);
      empty = value === '';
    }
    out.push({ name: m[1], file, line: i + 1, kind: 'dotenv', empty });
  }
  return out;
}

/* ------------------------------------------------------------------ yaml */

/**
 * Block-scoped `KEY: value` extraction. We do not need a YAML parser: CI and
 * compose files put variables under a small number of literal keys, and an
 * indentation walk is enough — plus it never throws on exotic YAML.
 */
export function parseYamlEnv(text, file) {
  const out = [];
  const lines = text.split(/\r?\n/);
  const ENV_KEYS = /^(?:env|environment):\s*$/;
  const ENV_INLINE = /^(?:env|environment):\s*\{(.*)\}\s*$/;
  // keys inside a k8s env item that describe the value, not a variable name
  const RESERVED = new Set([
    'name', 'value', 'valueFrom', 'key', 'optional', 'secretKeyRef',
    'configMapKeyRef', 'fieldRef', 'resourceFieldRef', 'port', 'protocol',
  ]);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();

    const inline = ENV_INLINE.exec(trimmed);
    if (inline) {
      for (const pair of inline[1].split(',')) {
        const key = pair.split(':')[0].trim().replace(/^['"]|['"]$/g, '');
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
          out.push({ name: key, file, line: i + 1, kind: 'yaml', empty: false });
        }
      }
      continue;
    }
    if (!ENV_KEYS.test(trimmed)) continue;

    // walk the block: everything more indented than the `env:` key
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (!l.trim()) continue;
      const ind = l.length - l.trimStart().length;
      if (ind <= indent) break;

      // "- name: FOO" (k8s) or "FOO: value" / "- FOO=value"
      const k8s = /^\s*-\s*name:\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(l);
      if (k8s) { out.push({ name: k8s[1], file, line: j + 1, kind: 'yaml', empty: false }); continue; }

      const pair = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(l);
      if (pair) {
        if (RESERVED.has(pair[1])) continue;   // k8s value:/valueFrom: etc.
        const rawValue = pair[2].trim();
        out.push({
          name: pair[1], file, line: j + 1, kind: 'yaml',
          empty: rawValue === '' || rawValue === "''" || rawValue === '""',
        });
        continue;
      }
      const item = /^\s*-\s*([A-Za-z_][A-Za-z0-9_]*)=/.exec(l);
      if (item) out.push({ name: item[1], file, line: j + 1, kind: 'yaml', empty: false });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ files */

const DOTENV_RE = /^\.env(\.[\w.-]+)?$/i;
const YAML_RE = /\.(ya?ml)$/i;

export async function collectSources(root, { maxFiles = 2000 } = {}) {
  const found = [];
  async function walk(dir, depth) {
    if (found.length >= maxFiles || depth > 6) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (['node_modules', '.git', 'dist', 'build', 'target', '.venv', 'venv', '__pycache__'].includes(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!e.isFile()) continue;
      if (DOTENV_RE.test(e.name) || YAML_RE.test(e.name)) found.push(full);
    }
  }
  await walk(root, 0);

  const defs = [];
  const sources = [];
  for (const file of found) {
    let text;
    try { text = await readFile(file, 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue;
    if (text.length > 2_000_000) continue;
    const name = basename(file);
    const entries = DOTENV_RE.test(name)
      ? parseDotenv(text, file)
      : parseYamlEnv(text, file);
    if (entries.length) {
      defs.push(...entries);
      sources.push({ file, count: entries.length, kind: DOTENV_RE.test(name) ? 'dotenv' : 'yaml' });
    }
  }
  return { defs, sources };
}
