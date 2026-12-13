# Launch copy — envgap

## GitHub About

> What does your code read that nothing provides? Reconciles every env var your source actually touches against .env files, CI configs, docker-compose and k8s manifests.

**Topics (11):**
`dotenv` `environment-variables` `config` `drift` `ci` `devops` `cli` `zero-dependency` `kubernetes` `docker-compose` `static-analysis`

---

## Show HN

Title: **Show HN: envgap – what does your code read that nothing provides?**

Body:

Every .env tool I could find compares two files. `env-drift-check`, `envlint`, `env-parity`, `envguard` — all of them answer "do my two .env files agree". GitHub search for `process.env unused variables scanner` returns **zero** repositories.

But the question that causes an outage is different: *what does this code read that nothing provides?* Deploying a new feature that reads `STRIPE_WEBHOOK_SECRET` when nobody added it to the CI env block is a 3am page, and no file-vs-file comparison catches it.

envgap reads the source, collects every variable actually touched, then checks it against `.env` files **and** the places production really gets config — GitHub Actions / GitLab `env:` blocks, `docker-compose` `environment:`, Kubernetes `env: - name:`.

```
$ envgap .
✗ missing  (code reads it, nothing provides it — this deploy fails)
  LOG_LEVEL                    src/main.go:6
  SENTRY_DSN                   src/cache.py:5
  STRIPE_WEBHOOK_SECRET        src/billing.ts:2

~ empty    (defined, but every definition is blank)
  HEALTHCHECK_TOKEN            .env.example:5

○ unused   (provided everywhere, read nowhere)
  LEGACY_MODE                  .env.example:7

✓ 5 matched · 3 missing · 1 empty · 2 unused
```

Reads JS/TS, Python, Go, Rust, Ruby, PHP, Java, C# and shell. Zero dependencies, no LLM, deterministic. Exit 1 on missing, so it works as a CI gate.

Deliberate limits, because guessing is worse than not knowing: `process.env[name]` with a computed key is reported as unverified, not guessed. Provider-injected variables (Vercel, Fly) look missing — you `--ignore` them, because a built-in provider allowlist would rot. And "unused" never fails the build, since it cannot see config read through a framework.

`--strict` adds the case I keep hitting: the variable is defined everywhere and every value is blank.

The thing I would most like to know: what other *providers* should be read, not ignored. Terraform `variable` blocks and Helm `values.yaml` are the two I keep being unsure about, because both are templated and a naive indentation walk would lie to you.

---

## Reddit (r/devops)

Title: **I wrote the .env checker I wanted: it compares code against production config, not file against file**

Every tool out there diffs `.env` against `.env.example`. Useful, but the failures I actually get paged for are different: a new code path reads `STRIPE_WEBHOOK_SECRET`, the variable exists in `.env.example` and nowhere in the CI env block, and it lands in staging fine because staging reads a different file.

envgap scans the source for the variables that are actually read (`process.env`, `os.getenv`, `os.Getenv`, `env::var`, `ENV[]`, `$_ENV`, `System.getenv`), then checks them against `.env` files **and** CI / compose / k8s env blocks.

```
$ envgap .
✗ missing  (code reads it, nothing provides it)
  STRIPE_WEBHOOK_SECRET        src/billing.ts:2
✓ 5 matched · 3 missing · 1 empty · 2 unused
```

Exit 1 on missing → usable as a gate. `--ignore 'APP_*'` for platform-injected vars.

It deliberately does not guess: computed keys are reported as unverified, "unused" never fails the build, and there is no provider allowlist.

Which provider's config would you want it to parse? ECS task definitions and Fly.io are the two I would add next, and I would rather hear which one is real for people than guess.

---

## V2EX

标题：**写了那个我一直想要的 .env 工具：比的是"代码要什么 vs 生产给什么"，不是两个文件互相比**

现存的这套工具（env-drift-check、envlint、env-parity、envguard……）做的都是 `.env` 和 `.env.example` 互相比。有用，但我被叫起来处理的那种故障不是这个：新代码读了 `STRIPE_WEBHOOK_SECRET`，变量只写在 `.env.example` 里，CI 的 env 块没有，staging 因为读的是另一个文件所以没事。

envgap 扫源码，收集真正被读到的变量（`process.env` / `os.getenv` / `os.Getenv` / `env::var` / `ENV[]` / `$_ENV` / `System.getenv`），再拿去比 `.env` 文件**以及** CI / compose / k8s 的 env 块。

```
$ envgap .
✗ missing  (code reads it, nothing provides it)
  STRIPE_WEBHOOK_SECRET        src/billing.ts:2
✓ 5 matched · 3 missing · 1 empty · 2 unused
```

缺失就退出 1，可以直接当 CI 门禁。平台注入的变量用 `--ignore 'APP_*'` 跳过。

它刻意不猜：计算出来的 key 标成"未验证"，"unused" 永远不让构建失败，也没有内置厂商白名单（那个迟早会过期）。

想听一句：还想让它解析哪家的配置？ECS task definition 和 Fly.io 是我下一步想加的两个，但更想先知道哪个对大家是真的。

---

## 发布检查清单

- [x] `npm test` 25/25
- [x] `npm run demo` 0.5 秒，输出符合 README
- [x] fixtures 全是假值（`sk_test_xxx`、`postgres://localhost`），无真实密钥
- [x] `.gitignore` 排除真实 `.env`，但保留 `.env.example`
- [ ] 公开仓库
- [ ] About + Topics
- [ ] npm 发布（包名 `envgap-cli`，`envgap` 已被占用）
