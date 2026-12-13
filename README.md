# envgap

**"Works on my machine" is usually one missing variable. envgap reads your code and tells you which ones nothing provides.**

```bash
$ envgap .

✗ missing  (code reads it, nothing provides it — this deploy fails)
  LOG_LEVEL                    src/main.go:6
  SENTRY_DSN                   src/cache.py:5
  STRIPE_WEBHOOK_SECRET        src/billing.ts:2

~ empty    (defined, but every definition is blank)
  HEALTHCHECK_TOKEN            .env.example:5

○ unused   (provided everywhere, read nowhere)
  LEGACY_MODE                  .env.example:7
  SMTP_HOST                    .env.example:6

✓ 5 matched  ·  3 missing  ·  1 empty  ·  2 unused  ·  4 code file(s) scanned
exit 1
```

## The direction that matters

Every existing tool compares **two `.env` files**, which answers "do my files agree". That is not the question that breaks a deploy. The question is:

> What does this code read that nothing provides?

envgap reads the source, collects every environment variable actually touched, then checks it against everything that could provide one — `.env` files **and** the places production really gets its config: CI workflows, `docker-compose`, Kubernetes manifests.

```
   source code            ──────────▶  reads
   process.env.X · os.getenv() · Getenv() · env::var() · ENV[] · $_ENV · $VAR

   .env / .env.*          ──────────▶  provides
   CI env: blocks
   docker-compose environment:
   k8s  env: - name:
```

## Run it

```bash
npx envgap-cli .          # once published
node bin/envgap.mjs .     # or straight from this repo
npm run demo              # 0.5s, scans a real 4-language fixture repo
```

Zero dependencies. Node 18+. Reads JS/TS, Python, Go, Rust, Ruby, PHP, Java/Kotlin, C# and shell.

## In CI

```yaml
- run: npx envgap-cli . --ignore 'NEXT_PUBLIC_*,APP_*'
```

Exit codes: `0` every read variable is provided · `1` something is missing · `2` usage error or nothing to scan.

`--strict` also fails on variables that are defined but blank everywhere — the deploy that "has" the variable and still crashes on an empty string.

## Options

```
--only <kind>      missing | unused | empty   (repeatable)
--ignore <names>   comma-separated names or prefixes (APP_*) to skip
--strict           also fail on "defined but empty"
--json             machine-readable output
--quiet, --no-color
```

## Honest boundaries

- **Static analysis only.** `process.env[name]` (a computed key) cannot be resolved, so those files are listed as unverified rather than guessed at.
- **It cannot know your platform's injected variables.** A hosting provider that injects `DATABASE_URL` at runtime will look like a missing variable. Use `--ignore` for those — the tool deliberately does not guess a provider allowlist.
- **"Unused" means "read nowhere in the scanned source".** Code that reads config through a framework (Django settings, Spring `@Value`) is invisible to it, so `unused` is a hint, not a verdict. It never fails the build.
- **YAML handling is indentation-based, not a full parser.** It covers `env:` / `environment:` blocks in CI, compose and k8s. Exotic templating (Helm `{{ }}`) will produce noise.
- **No secret scanning.** It compares names, never values. Safe to run on repos with real `.env` files.

## Why not just `.env.example` diffing

Because the failure mode is asymmetric. A variable missing from `.env.example` costs a new contributor five minutes. A variable missing from **production** costs an outage. The first is a file comparison; the second requires knowing what the code reads.

MIT licensed.

---

[中文说明](README.zh-CN.md) · [Roadmap](ROADMAP.md)
