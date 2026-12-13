#!/usr/bin/env node
/**
 * envgap — what does your code read that nothing provides?
 *
 *   envgap .                      scan the current repo
 *   envgap . --only missing       only the deploys that will fail
 *   envgap . --json
 */
import { stat } from 'node:fs/promises';
import { relative, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { argv, exit, stdout, stderr } from 'node:process';
import { scanRepo } from '../src/scan.mjs';
import { collectSources } from '../src/sources.mjs';
import { reconcile } from '../src/reconcile.mjs';

const VERSION = '0.1.0';

const HELP = `envgap ${VERSION} — what does your code read that nothing provides?

Usage
  envgap [dir] [options]

Options
  --only <kind>      missing | unused | empty   (repeatable; default: all)
  --ignore <names>   comma-separated names or prefixes (APP_*) to skip
  --json             machine-readable output
  --strict           also fail on "defined but empty" (exit 1)
  --quiet            only the exit code
  --no-color         plain text
  -h, --help
  -v, --version

Exit codes
  0  every variable the code reads is provided somewhere
  1  at least one variable is read but never provided
  2  usage error, or nothing to scan

What it compares
  reads   process.env.X · import.meta.env.X · os.environ · os.getenv · Getenv
          env::var · ENV[] · $_ENV · System.getenv · Environment.GetEnvironmentVariable · $VAR
  provides .env / .env.* files, and env:/environment: blocks in CI, docker-compose
          and Kubernetes manifests

The direction that matters is code → env. Comparing two .env files tells you
your files agree; it does not tell you your deploy is complete.
`;

const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m',
};

function parseArgs(args) {
  const o = {
    dir: '.', only: [], ignore: [], json: false, strict: false,
    quiet: false, color: stdout.isTTY && !process.env.NO_COLOR, help: false, version: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const take = () => {
      const v = args[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '--only': {
        const v = take();
        if (!['missing', 'unused', 'empty'].includes(v)) throw new Error(`unknown kind: ${v}`);
        o.only.push(v); break;
      }
      case '--ignore':
        for (const p of take().split(',')) if (p.trim()) o.ignore.push(p.trim());
        break;
      case '--json': o.json = true; break;
      case '--strict': o.strict = true; break;
      case '--quiet': o.quiet = true; break;
      case '--no-color': o.color = false; break;
      case '-h': case '--help': o.help = true; break;
      case '-v': case '--version': o.version = true; break;
      default:
        if (a.startsWith('-')) throw new Error(`unknown option: ${a}`);
        o.dir = a;
    }
  }
  return o;
}

const paint = (o, col, s) => (o.color ? col + s + C.reset : s);
const rel = (root, f) => (f ? relative(root, f) || basename(f) : '');

export function render(o, result, root, filesScanned) {
  const lines = [];
  const want = (k) => !o.only.length || o.only.includes(k);

  if (want('missing') && result.missing.length) {
    lines.push(paint(o, C.bold, `✗ missing  ${paint(o, C.dim, '(code reads it, nothing provides it — this deploy fails)')}`));
    for (const m of result.missing) {
      const first = m.uses[0];
      lines.push(`  ${paint(o, C.red, m.name.padEnd(28))} ${paint(o, C.dim, `${rel(root, first.file)}:${first.line}`)}` +
        (m.uses.length > 1 ? paint(o, C.dim, `  +${m.uses.length - 1} more`) : ''));
    }
    lines.push('');
  }

  if (want('empty') && result.empty.length) {
    lines.push(paint(o, C.bold, `~ empty    ${paint(o, C.dim, '(defined, but every definition is blank)')}`));
    for (const e of result.empty) {
      const first = e.defs[0];
      lines.push(`  ${paint(o, C.yellow, e.name.padEnd(28))} ${paint(o, C.dim, `${rel(root, first.file)}:${first.line}`)}`);
    }
    lines.push('');
  }

  if (want('unused') && result.unused.length) {
    lines.push(paint(o, C.bold, `○ unused   ${paint(o, C.dim, '(provided everywhere, read nowhere)')}`));
    for (const u of result.unused) {
      const first = u.defs[0];
      lines.push(`  ${paint(o, C.dim, u.name.padEnd(28))} ${paint(o, C.dim, `${rel(root, first.file)}:${first.line}`)}`);
    }
    lines.push('');
  }

  if (result.dynamic.length) {
    lines.push(paint(o, C.dim, `? ${result.dynamic.length} file(s) read env dynamically (process.env[name]) — not verified`));
    lines.push('');
  }

  const bits = [
    paint(o, C.green, `✓ ${result.matched.length} matched`),
    result.missing.length ? paint(o, C.red, `${result.missing.length} missing`) : null,
    result.empty.length ? paint(o, C.yellow, `${result.empty.length} empty`) : null,
    result.unused.length ? paint(o, C.dim, `${result.unused.length} unused`) : null,
    paint(o, C.dim, `${filesScanned} code file(s) scanned`),
  ].filter(Boolean);
  lines.push(bits.join(paint(o, C.dim, '  ·  ')));
  return lines.join('\n') + '\n';
}

async function main() {
  let o;
  try { o = parseArgs(argv.slice(2)); }
  catch (e) { stderr.write(`envgap: ${e.message}\n\n${HELP}`); exit(2); }
  if (o.help) { stdout.write(HELP); return 0; }
  if (o.version) { stdout.write(VERSION + '\n'); return 0; }

  try {
    const st = await stat(o.dir);
    if (!st.isDirectory()) throw new Error(`not a directory: ${o.dir}`);
  } catch (e) {
    stderr.write(`envgap: ${e.message || 'cannot read ' + o.dir}\n`);
    return 2;
  }

  const [{ refs, dynamicFiles, scanned }, { defs, sources }] = await Promise.all([
    scanRepo(o.dir),
    collectSources(o.dir),
  ]);

  if (!scanned.length) {
    stderr.write('envgap: no source files found — is this the right directory?\n');
    return 2;
  }

  const result = reconcile({ refs, defs, dynamicFiles, ignore: o.ignore });

  if (o.json) {
    stdout.write(JSON.stringify({
      dir: o.dir,
      scanned: scanned.length,
      sources: sources.map((s) => ({ file: rel(o.dir, s.file), kind: s.kind, count: s.count })),
      matched: result.matched.length,
      missing: result.missing.map((m) => ({
        name: m.name,
        uses: m.uses.map((u) => ({ file: rel(o.dir, u.file), line: u.line, lang: u.lang })),
      })),
      empty: result.empty.map((e) => ({
        name: e.name,
        defs: e.defs.map((d) => ({ file: rel(o.dir, d.file), line: d.line })),
      })),
      unused: result.unused.map((u) => ({
        name: u.name,
        defs: u.defs.map((d) => ({ file: rel(o.dir, d.file), line: d.line })),
      })),
      dynamicFiles: result.dynamic.map((f) => rel(o.dir, f)),
    }, null, 2) + '\n');
  } else if (!o.quiet) {
    stdout.write(render(o, result, o.dir, scanned.length));
  }

  const fail = result.missing.length > 0 || (o.strict && result.empty.length > 0);
  return fail ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().then((code) => exit(code)).catch((e) => {
    stderr.write(`envgap: ${e && e.stack || e}\n`);
    exit(2);
  });
}
