#!/usr/bin/env node
/**
 * 10-second demo: point envgap at a small but realistic repo.
 * Runs the real scanner against real files — nothing is stubbed.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const CLI = path.join(root, 'bin', 'envgap.mjs');
const REPO = path.join(root, 'fixtures', 'repo');

const line = (t) => console.log(`\n\x1b[1m${t}\x1b[0m`);
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: root });

line('The repo we are about to scan');
for (const f of ['src/db.ts', 'src/billing.ts', 'src/cache.py', 'src/main.go', '.env.example',
  '.github/workflows/ci.yml', 'docker-compose.yml']) {
  console.log('  ' + f);
}

line('What the code actually reads');
console.log(readFileSync(path.join(REPO, 'src/billing.ts'), 'utf8').trim().split('\n').slice(0, 2).join('\n'));
console.log(readFileSync(path.join(REPO, 'src/cache.py'), 'utf8').trim().split('\n').slice(2, 4).join('\n'));

line('envgap .');
const res = run([REPO, '--no-color']);
process.stdout.write(res.stdout);

line('envgap . --json  (just the names)');
const json = run([REPO, '--json']);
try {
  const j = JSON.parse(json.stdout);
  console.log('missing :', j.missing.map((m) => m.name).join(', ') || '(none)');
  console.log('empty   :', j.empty.map((m) => m.name).join(', ') || '(none)');
  console.log('unused  :', j.unused.map((m) => m.name).join(', ') || '(none)');
  console.log('matched :', j.matched);
  console.log('sources :', j.sources.map((s) => `${s.kind}:${path.basename(s.file)}(${s.count})`).join(' '));
} catch {
  console.log('(json parse failed)');
  process.stdout.write(json.stdout);
}

const ok = res.status === 1 && /STRIPE_WEBHOOK_SECRET/.test(res.stdout) && /LOG_LEVEL/.test(res.stdout);
console.log(ok
  ? '\n\x1b[32mExit code 1: this repo would crash at runtime. That is the point.\x1b[0m'
  : '\n\x1b[31mUnexpected result.\x1b[0m');
process.exit(ok ? 0 : 1);
