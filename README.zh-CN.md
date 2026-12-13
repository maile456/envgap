# envgap

**"本地能跑线上不能跑"，通常就是一个变量没人给。envgap 读代码，告诉你缺哪个。**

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

## 方向才是重点

现有的工具**全都在比较两个 `.env` 文件**，回答的是"我的文件一致吗"。那不是会炸上线的问题。会炸的问题是这个：

> 这份代码读了什么，而没有任何地方提供？

envgap 扫源码，收集代码真正碰过的每一个环境变量，再拿它去比对所有可能提供变量的地方——`.env` 文件，**以及生产真正拿到配置的地方**：CI 工作流、`docker-compose`、Kubernetes manifest。

```
   源码                    ──────────▶  读
   process.env.X · os.getenv() · Getenv() · env::var() · ENV[] · $_ENV · $VAR

   .env / .env.*           ──────────▶  提供
   CI 的 env: 块
   docker-compose 的 environment:
   k8s 的 env: - name:
```

## 跑起来

```bash
npx envgap-cli .          # 发布到 npm 后
node bin/envgap.mjs .     # 或者直接跑仓库里的文件
npm run demo              # 0.5 秒，扫一个真实的四语言 fixture 仓库
```

零依赖，Node 18+。支持 JS/TS、Python、Go、Rust、Ruby、PHP、Java/Kotlin、C#、shell。

## 放进 CI

```yaml
- run: npx envgap-cli . --ignore 'NEXT_PUBLIC_*,APP_*'
```

退出码：`0` 读到的变量都有提供 · `1` 有缺失 · `2` 用法错误或没东西可扫。

`--strict` 会额外把"定义了但到处都是空值"也算失败——那种"变量有，但值是空串，照样崩"的部署。

## 参数

```
--only <kind>      missing | unused | empty（可重复）
--ignore <names>   逗号分隔的名字或前缀（APP_*），跳过
--strict           把"定义为空"也算失败
--json             机器可读输出
--quiet, --no-color
```

## 诚实的边界

- **只有静态分析。** `process.env[name]` 这种计算出来的 key 解不出来，这类文件会被列成"未验证"，而不是瞎猜。
- **它不知道你的平台注入了什么。** 托管平台运行时注入的 `DATABASE_URL` 会被当成缺失。用 `--ignore` 处理——它故意不内置厂商白名单去猜。
- **"unused" 意思是"扫到的源码里没人读"。** 通过框架读配置的（Django settings、Spring `@Value`）它看不见，所以 unused 是提示，不是判决，永远不会让构建失败。
- **YAML 是按缩进处理的，不是完整解析器。** 覆盖 CI、compose、k8s 的 `env:` / `environment:` 块。Helm 的 `{{ }}` 模板会产生噪音。
- **不扫密钥。** 只比名字，从不看值。带真实 `.env` 的仓库也能安全运行。

## 为什么不是再做一个 `.env.example` 比对器

因为失败是不对称的。变量漏在 `.env.example` 里，代价是新同事浪费五分钟。变量漏在**生产**里，代价是一次故障。前者是文件比对，后者需要知道代码读了什么。

MIT 协议。
