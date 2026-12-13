# Roadmap

v0.1 answers one question with one command: **what does the code read that nothing provides.** Everything below is written down so the direction is visible, not so it can be announced early.

## v0.2 — accuracy

- [ ] Framework-aware readers: Django `settings.py`, Spring `@Value("${X}")`, Rails `Rails.application.credentials`, Next.js `next.config` env blocks
- [ ] Resolve `process.env[name]` when the key is a string literal assigned nearby (`const k = 'FOO'; process.env[k]`)
- [ ] Report the *line* for every definition, not just the first, so "which file forgot it" is one click away
- [ ] `--baseline <file>`: accept today's gaps, fail only on new ones (the only way to adopt this in a legacy repo)

## v0.3 — more providers

- [ ] `.env.vault` / dotenv-vault files
- [ ] Terraform `variable` / `locals` blocks
- [ ] Helm `values.yaml` → `env:` template extraction
- [ ] AWS ECS task definitions, Fly.io `fly.toml`, Railway `railway.json`
- [ ] `--provider vercel|fly|railway` presets that pre-seed the ignore list instead of guessing

## v0.4 — from lint to contract

- [ ] Type/format assertions on values (`"types": {"PORT": "int", "DATABASE_URL": "url"}`) — compared across environments, never printed
- [ ] `envgap matrix .env.*`: a table of which variable exists in which environment, so drift is one screen instead of six files
- [ ] `envgap sync --from .env.example --to .env.local --dry-run`: generate the missing keys, never touch values

## v1.0 — the config contract

- [ ] `envgap serve`: a local UI that shows the matrix, the gaps, and lets you tick off "expected in production"
- [ ] GitHub Action with inline PR annotations on the exact line that reads an unprovided variable
- [ ] Signed `envgap.lock`: a committed manifest of required variable names + types, so a rename in code fails CI before it reaches staging

## Explicit non-goals

- **Not a secret manager.** It never reads or transmits values. That is a deliberate architectural boundary: a tool you can run on a laptop with real `.env` files without thinking about it.
- **Not a runtime injector.** It reports; your platform injects.
- **No LLM.** Every answer comes from static analysis, so the same repo always produces the same report.
