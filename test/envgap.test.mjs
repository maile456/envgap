import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { scanText, scanRepo, BUILTIN } from '../src/scan.mjs';
import { parseDotenv, parseYamlEnv, collectSources } from '../src/sources.mjs';
import { reconcile } from '../src/reconcile.mjs';

const CLI = fileURLToPath(new URL('../bin/envgap.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/repo', import.meta.url));

/* ------------------------------------------------------------------ scan */

test('scan: js reads via process.env and bracket form', () => {
  const { refs } = scanText(`
    const a = process.env.DATABASE_URL;
    const b = process.env["STRIPE_KEY"];
    const c = import.meta.env.VITE_API;
  `, 'a.ts', 'js');
  assert.deepEqual(refs.map((r) => r.name).sort(), ['DATABASE_URL', 'STRIPE_KEY', 'VITE_API']);
});

test('scan: js comments are not reads', () => {
  const { refs } = scanText(`
    // process.env.COMMENTED_OUT
    const x = process.env.REAL_ONE;
  `, 'a.js', 'js');
  assert.deepEqual(refs.map((r) => r.name), ['REAL_ONE']);
});

test('scan: js dynamic access is flagged, not guessed', () => {
  const { refs, dynamic } = scanText('const k = process.env[name];', 'a.js', 'js');
  assert.equal(refs.length, 0);
  assert.equal(dynamic, true);
});

test('scan: python os.getenv / os.environ / pydantic', () => {
  const { refs } = scanText(`
REDIS = os.getenv("REDIS_URL")
TTL = os.environ["CACHE_TTL"]
DSN = os.environ.get('SENTRY_DSN')
class S(BaseSettings):
    token: str = env.str("API_TOKEN")
`, 'a.py', 'python');
  assert.deepEqual(refs.map((r) => r.name).sort(), ['API_TOKEN', 'CACHE_TTL', 'REDIS_URL', 'SENTRY_DSN']);
});

test('scan: go, rust, ruby, php, java, csharp, shell', () => {
  const cases = [
    ['go', 'x := os.Getenv("LOG_LEVEL")', ['LOG_LEVEL']],
    ['rust', 'let x = env::var("RUST_LOG");', ['RUST_LOG']],
    ['ruby', 'x = ENV["RAILS_ENV"]', ['RAILS_ENV']],
    ['php', 'x = env("APP_KEY");', ['APP_KEY']],
    ['java', 'String x = System.getenv("JAVA_OPTS");', ['JAVA_OPTS']],
    ['csharp', 'var x = Environment.GetEnvironmentVariable("DOTNET_ENV");', ['DOTNET_ENV']],
    ['shell', 'echo $DEPLOY_TARGET ${BUILD_ID}', ['DEPLOY_TARGET', 'BUILD_ID']],
  ];
  for (const [lang, code, expected] of cases) {
    const { refs } = scanText(code, 'f', lang);
    assert.deepEqual(refs.map((r) => r.name).sort(), expected.sort(), lang);
  }
});

test('scan: lowercase and short names are not env vars', () => {
  const { refs } = scanText('const a = process.env.lowercase; const b = $X;', 'a.js', 'js');
  assert.equal(refs.filter((r) => r.name === 'lowercase').length, 0);
});

/* -------------------------------------------------------------- dotenv */

test('dotenv: export, quotes, comments, empty values, BOM', () => {
  const defs = parseDotenv('\uFEFF# comment\nexport A=1\nB="two"\nC=\nD=\'x\'\nnot a pair\n', '.env.example');
  assert.deepEqual(defs.map((d) => d.name), ['A', 'B', 'C', 'D']);
  assert.equal(defs.find((d) => d.name === 'C').empty, true);
  assert.equal(defs.find((d) => d.name === 'B').empty, false);
});

/* ----------------------------------------------------------------- yaml */

test('yaml: github actions env block', () => {
  const defs = parseYamlEnv(`
jobs:
  test:
    env:
      NODE_ENV: test
      DATABASE_URL: postgres://ci/app
    steps:
      - run: npm test
`, 'ci.yml');
  assert.deepEqual(defs.map((d) => d.name), ['NODE_ENV', 'DATABASE_URL']);
});

test('yaml: docker-compose environment block', () => {
  const defs = parseYamlEnv(`
services:
  api:
    environment:
      DATABASE_URL: postgres://db/app
      REDIS_URL: redis://cache:6379
`, 'docker-compose.yml');
  assert.deepEqual(defs.map((d) => d.name), ['DATABASE_URL', 'REDIS_URL']);
});

test('yaml: kubernetes - name: form', () => {
  const defs = parseYamlEnv(`
spec:
  containers:
    - name: app
      env:
        - name: LOG_LEVEL
          value: info
        - name: SENTRY_DSN
          valueFrom: { secretKeyRef: { name: s, key: k } }
`, 'deploy.yaml');
  assert.deepEqual(defs.map((d) => d.name), ['LOG_LEVEL', 'SENTRY_DSN']);
});

test('yaml: unrelated keys are not env', () => {
  const defs = parseYamlEnv('name: ci\non: [push]\njobs:\n  a:\n    runs-on: x\n', 'ci.yml');
  assert.equal(defs.length, 0);
});

/* ------------------------------------------------------------ reconcile */

const ref = (name, line = 1) => ({ name, file: 'a.ts', line, lang: 'js' });
const def = (name, file = '.env.example', empty = false) => ({ name, file, line: 1, kind: 'dotenv', empty });

test('reconcile: missing is code-read but nowhere defined', () => {
  const r = reconcile({ refs: [ref('A'), ref('B')], defs: [def('A')], dynamicFiles: [], ignore: [] });
  assert.deepEqual(r.missing.map((m) => m.name), ['B']);
  assert.deepEqual(r.matched.map((m) => m.name), ['A']);
});

test('reconcile: builtins are never missing, but also never unused', () => {
  const r = reconcile({
    refs: [ref('NODE_ENV'), ref('PATH')],
    defs: [def('NODE_ENV')],
    dynamicFiles: [], ignore: [],
  });
  assert.equal(r.missing.length, 0, 'NODE_ENV/PATH must not be reported missing');
  assert.equal(r.unused.length, 0, 'NODE_ENV is read by the code, so not unused');
});

test('reconcile: unused is defined but never read', () => {
  const r = reconcile({ refs: [], defs: [def('LEGACY')], dynamicFiles: [], ignore: [] });
  assert.deepEqual(r.unused.map((u) => u.name), ['LEGACY']);
});

test('reconcile: empty is defined but blank everywhere', () => {
  const r = reconcile({
    refs: [ref('T')],
    defs: [def('T', '.env.example', true), def('T', '.env.local', true)],
    dynamicFiles: [], ignore: [],
  });
  assert.deepEqual(r.empty.map((e) => e.name), ['T']);
  assert.equal(r.missing.length, 0);
});

test('reconcile: one non-empty definition is enough', () => {
  const r = reconcile({
    refs: [ref('T')],
    defs: [def('T', '.env.example', true), def('T', '.env.local', false)],
    dynamicFiles: [], ignore: [],
  });
  assert.equal(r.empty.length, 0);
});

test('reconcile: ignore accepts names and prefixes', () => {
  const r = reconcile({
    refs: [ref('APP_ONE'), ref('APP_TWO'), ref('OTHER')],
    defs: [],
    dynamicFiles: [],
    ignore: ['APP_*'],
  });
  assert.deepEqual(r.missing.map((m) => m.name), ['OTHER']);
});

/* ------------------------------------------------------------------- cli */

function cli(args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

test('cli: fixture repo reports 3 missing and exits 1', async () => {
  const r = await cli([FIXTURE, '--no-color']);
  assert.equal(r.code, 1);
  assert.match(r.out, /STRIPE_WEBHOOK_SECRET/);
  assert.match(r.out, /SENTRY_DSN/);
  assert.match(r.out, /LOG_LEVEL/);
  assert.doesNotMatch(r.out, /NODE_ENV/, 'builtin must not appear');
  assert.match(r.out, /5 matched/);
});

test('cli: --json has the documented shape', async () => {
  const r = await cli([FIXTURE, '--json']);
  assert.equal(r.code, 1);
  const j = JSON.parse(r.out);
  assert.equal(j.missing.length, 3);
  assert.ok(j.missing.every((m) => m.name && Array.isArray(m.uses) && m.uses[0].file));
  assert.ok(Array.isArray(j.sources) && j.sources.length >= 2);
  assert.ok(j.scanned >= 4);
});

test('cli: --only missing hides the other sections', async () => {
  const r = await cli([FIXTURE, '--no-color', '--only', 'missing']);
  assert.match(r.out, /✗ missing/);
  assert.doesNotMatch(r.out, /○ unused/);
});

test('cli: --ignore silence a known-injected variable', async () => {
  const r = await cli([FIXTURE, '--no-color', '--ignore', 'STRIPE_WEBHOOK_SECRET,LOG_LEVEL,SENTRY_DSN']);
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /✗ missing/);
});

test('cli: --strict fails on empty definitions', async () => {
  const loose = await cli([FIXTURE, '--no-color', '--ignore', 'STRIPE_WEBHOOK_SECRET,LOG_LEVEL,SENTRY_DSN']);
  assert.equal(loose.code, 0);
  const strict = await cli([FIXTURE, '--no-color', '--strict', '--ignore', 'STRIPE_WEBHOOK_SECRET,LOG_LEVEL,SENTRY_DSN']);
  assert.equal(strict.code, 1, 'HEALTHCHECK_TOKEN is defined but blank');
});

test('cli: bad usage exits 2', async () => {
  assert.equal((await cli(['--nope'])).code, 2);
  assert.equal((await cli(['--only', 'bogus', FIXTURE])).code, 2);
  assert.equal((await cli(['does-not-exist-dir'])).code, 2);
});

test('cli: version and help', async () => {
  assert.equal((await cli(['--version'])).out.trim(), '0.1.0');
  assert.match((await cli(['--help'])).out, /what does your code read/);
});

test('cli: a repo with no source files exits 2, not 1', async () => {
  const r = await cli([path.join(FIXTURE, 'src', '__none__')]);
  assert.equal(r.code, 2);
});
