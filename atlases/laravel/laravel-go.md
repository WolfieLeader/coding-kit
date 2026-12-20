# Laravel for Go

What Laravel's Go port ships, how it works, and how its own repositories are set up.

- **Repositories:** `GA` is the app skeleton `laravel/go`. `GF` is the framework `laravel/go-framework`, Go module `go.laravel.com`.
  `GA:path:line` and `GF:path:line` are lines at the SHAs in [README.md](README.md).
- **Web pages:** `blog-go:line` is a line of [the launch post](https://laravel.com/blog/introducing-laravel-for-go), read as Markdown on 2026-12-20.
- **Docs:** the framework ships its docs in `GF:docs/`. They match `https://laravel.com/go/docs`.

## Identity

| Fact | Source |
| --- | --- |
| "Laravel Go is in beta" | blog-go:3 |
| Launch post dated December 2, 2026 | blog-go:5 |
| The docs site labels it "Laravel Go (0.x)" | `https://laravel.com/docs`, read 2026-12-20 |
| Latest release `v0.4.0`, 2026-12-16, on both repositories; earlier `v0.3.0` 2026-12-08, `v0.2.0` 2026-12-04 | `gh api repos/laravel/{go,go-framework}/releases` |
| `go.laravel.com` versions on the module proxy: v0.1.0, v0.1.1, v0.1.2, v0.2.0, v0.3.0, v0.4.0 | `proxy.golang.org/go.laravel.com/@v/list` |
| v0.4.0's origin: `github.com/laravel/go-framework`, commit `1ba7bf6`, tag `refs/tags/v0.4.0` | `proxy.golang.org/go.laravel.com/@v/v0.4.0.info` |
| `go.laravel.com` resolves to `https://github.com/laravel/go-framework` | `go-import` meta tag at `https://go.laravel.com/?go-get=1` |
| `laravel/go`: 2,480 stars, 96 forks, MIT, created 2026-11-10, pushed 2026-12-18 | `gh api repos/laravel/go`, 2026-12-20 |
| `laravel/go-framework`: 836 stars, 182 forks, MIT, created 2026-11-10, pushed 2026-12-18 | `gh api repos/laravel/go-framework`, 2026-12-20 |
| Minimum Go: "Laravel needs Go 1.27 or later." | `GF:docs/installation.md:29`, `GF:go.mod:3` |
| Framework size: 692 `.go` files, 223 of them `_test.go` | `find GF -name '*.go'` |
| "Laravel Go is built directly on Go's standard `net/http` package and goroutines, with no third-party web framework underneath." | blog-go:23 |
| "shared dependencies are wired once at startup in `services/services.go` rather than hidden behind a dynamic container" | blog-go:25 |
| The framework uses methods with type parameters: `func (r *Request) Validate[T any]() (T, error)` | `GF:web/validate.go:88`, `GF:web/request.go:574` |

## Components

Package paths are under `go.laravel.com/`.
"Wraps" names the third-party or standard library underneath, from the package's imports.

| Laravel component | Ported | Go package | Wraps | Source |
| --- | --- | --- | --- | --- |
| Routing | Yes | `routing` | `net/http` `ServeMux` | `GF:routing/table.go:98,115`, `GF:routing/router.go:15-22` |
| Requests, responses | Yes | `web` | `net/http`; `*web.Request` embeds `*http.Request` | blog-go:25 |
| Middleware, CSRF, CORS | Yes | `middleware` | `github.com/rs/cors` for CORS | `GF:middleware/cors.go:11` |
| Validation | Yes | `validation`, `validation/rule` | Own code: `reflect`, `encoding/json/v2` | `GF:validation/for.go:3-10`, `GF:validation/field.go:6` |
| Query builder, raw SQL | Yes | `db` | `database/sql` | `GF:db/db.go:36` |
| PostgreSQL driver | Yes | `db/postgres` | `github.com/jackc/pgx/v5` (and its `stdlib`) | `GF:db/postgres/postgres.go:24-27` |
| MySQL, MariaDB driver | Yes | `db/mysql` | `github.com/go-sql-driver/mysql` | `GF:db/mysql/mysql.go:28` |
| SQLite driver | Yes | `db/sqlite` | `modernc.org/sqlite` (pure Go) | `GF:db/sqlite/sqlite.go:1,29` |
| ORM (Eloquent) | Yes | `model` | Own code, reflection over struct fields | `GF:model/reflected.go:13-17` |
| Schema builder, migrations | Yes | `schema`, `db` | Own code | `GF:docs/migrations.md:26` |
| Pagination | Yes | `pagination` | Own code | `GF:docs/pagination.md` |
| Seeding, factories | Yes | `factory`, root `seed.go` | Own code | `GF:docs/seeding.md`, `GF:docs/factories.md` |
| Redis | Yes | `redis` | `github.com/redis/go-redis/v9` | `GF:go.mod:12` |
| Config, `.env` | Yes | `config` | `github.com/joho/godotenv` | `GF:go.mod:11` |
| Service container | No: a typed `Services` struct | `laravel.BuildServices`, `laravel.ServicesOf` | — | `GF:laravel.go:763,782`, `GA:services/services.go:10-18` |
| Console (Artisan) | Yes | `console` | `golang.org/x/term` | `GF:console/editor.go:13` |
| Prompts | Yes, in `console` | `console` (`c.Search`, menus, validation) | Own code | `GF:docs/console.md:395-616` |
| Queues | Yes | `queue` | database; `go-redis`; SQS and Laravel Cloud via an own AWS SigV4 signer | `GF:docs/queues.md:101-106`, `GF:internal/aws/signer.go` |
| Cache | Yes | `cache` | memory, database, redis, failover, discard | `GF:docs/cache.md:69-73` |
| Session, cookies | Yes | `session`, `cookie` | cookie (default), database, file, redis | `GF:docs/session.md:26-33` |
| Mail | Yes | `mail`, `mail/resend`, `mail/ses` | Own HTTP clients; no SMTP mailer listed | `GF:docs/mail.md:49-58` |
| Notifications, Slack, SMS | Yes | `notification`, `slack`, `sms` | Own code | `GF:docs/notifications.md`, `GF:docs/slack.md`, `GF:docs/sms.md` |
| Logging | Yes | `log` | `log/slog` | `GF:log/` imports |
| Views, Blade | Yes, as Go templates | `view` | `html/template` | `GF:docs/views.md:21` |
| Vite | Yes | `vite` | Own code | `GF:docs/vite.md` |
| Inertia | Yes | `inertia` | Own code, `encoding/json/v2` | `GF:inertia/` imports |
| Authentication | Yes | `auth` | Own code | `GF:docs/authentication.md` |
| Authorization (policies) | Yes | `auth` (`auth.Ability`) | Own code | `GA:AGENTS.md:44` |
| Hashing | Yes, bcrypt only | `hash` | `golang.org/x/crypto/bcrypt` | `GF:docs/hashing.md:14` |
| Encryption | Yes | `crypt` | Standard `crypto/aes`, `crypto/cipher`, `crypto/hmac` | `GF:docs/encryption.md:18,33` |
| Email verification, password reset | Yes | `auth` | Own code | `GF:docs/verification.md`, `GF:docs/passwords.md` |
| Socialite | Yes, as social login (Google, GitHub, Microsoft) | social login | Own code | blog-go:472 |
| Pennant | Yes, as feature flags | `feature` | Own code | `GF:docs/feature-flags.md` |
| Scout / Search | Yes | `search` | Own code; `database` engine | `GF:docs/search.md` |
| Broadcasting, Reverb | Yes; Reverb server built in (`reverb:start`) | `broadcast`, root `reverb.go` | Own WebSocket code | `GF:internal/reverb/websocket.go`, blog-go:425 |
| Events, listeners | Yes | `event` | Own code | `GF:docs/events.md` |
| Task scheduling | Yes | `schedule` | Own code | `GF:docs/scheduling.md` |
| Concurrency | Yes, as tasks | `task` | goroutines | blog-go:182-216 |
| HTTP client | Yes | `httpclient` | `net/http` | `GF:docs/http-client.md` |
| File storage | Yes | `storage` | local disks; S3 via own signer | `GF:docs/filesystem.md:39-40`, `GF:internal/aws/signer.go` |
| Processes | Yes | `process` | `os/exec` | `GF:docs/processes.md` |
| Rate limiting | Yes | `rate` | Own code | `GF:docs/rate-limiting.md` |
| Strings, numbers, dates, Lottery | Yes | `str`, `number`, `numeric`, `date`, `lottery` | `github.com/gertd/go-pluralize` in `str` | `GF:str/str.go:30` |
| Uploads (MIME sniffing) | Yes | `web` | `github.com/gabriel-vasile/mimetype` | `GF:web/upload.go:8` |
| Precognition | Yes | `routing` (`Precognitive()`), `web` | Own code | `GF:CHANGELOG.md` v0.4.0 |
| Head metadata (Laravel Head) | Yes | `head` | Own code | `GF:docs/head.md` |
| Tracing (OpenTelemetry) | New: no PHP page | `tracing` | `go.opentelemetry.io/otel` v1.47.0 | `GF:go.mod:14-18` |
| Durable workflows | New: no PHP page | `workflow` | Own code, runs on queue workers | blog-go:307 |
| Package development | Yes | root `package.go`, `vendor:publish` | Own code | `GF:docs/packages.md`, `GF:vendor_publish.go:20` |
| Testing helpers | Yes | `laraveltest` + 11 `*test` fake packages | `testing` | `GF:docs/testing.md:948-956` |
| Localization | No guide in the docs index | — | — | `https://laravel.com/go/docs.md` |
| Collections, Contracts, Facades | No guide in the docs index | — | — | `https://laravel.com/go/docs.md` |
| AI SDK, MCP, Boost, Converse | No guide in the docs index | — | — | `https://laravel.com/go/docs.md` |
| Sanctum, Passport, Fortify | No guide; stateless auth guard pattern documented | — | — | `GF:docs/authentication.md:717-721` |
| Horizon, Pulse, Telescope | No guide in the docs index | — | — | `https://laravel.com/go/docs.md` |
| Cashier, Dusk, Envoy, Octane, Sail, Pint, MongoDB, images | No guide in the docs index | — | — | `https://laravel.com/go/docs.md` |

## Validation

| Fact | Source |
| --- | --- |
| Input is a struct with `json` tags and a `Rules` method that calls `validation.For(f, rule.Field(&f.Title, ...))` | `GF:docs/validation.md:72-96` |
| "Because each field is referenced by its struct pointer (`&f.Title`), misspelled field names fail to compile." | `GF:docs/validation.md:98` |
| `For` matches each field pointer to the target's fields "using their json tags (or Go field names when untagged)" | `GF:validation/for.go:32-34` |
| `For` panics if a pointer "does not refer to an exported field of target", or if `rule.Each` is on a non-collection | `GF:validation/for.go:43-47` |
| Cross-field rules also take pointers: `Same(&f.Email)`, `GT(&f.Minimum)`, `After(&f.StartsOn)` | `GF:docs/validation.md:960` and the rule tables after it |
| Database rules check column names against the model, "so a misspelled column panics right away" | `GF:docs/validation.md:1300` |
| No type rules needed: "A `string` field accepts only text, and an `int` field accepts only whole numbers." | `GF:docs/validation.md:100` |
| Binding: `r.Validate[T]()` fills `T` from the request and checks its rules | `GF:web/validate.go:88-93` |
| A null in a list of value types, or for `Sometimes[int]`, fails `required`, "because rules skip null and the item would otherwise hold a zero value no rule checked" | `GF:web/validate.go:70-76` |
| `validation.Sometimes[T]` separates a field the request left out from one sent as `null` | `GF:docs/validation.md:162` |
| `transform:"lowercase"` / `"uppercase"` tags normalize strings while binding | `GF:docs/validation.md:219` |
| `rule.Bail` stops a field at its first failure | `GF:docs/validation.md:254` |
| Optional `Authorize` method: "`Validate` calls `Authorize` first, before it binds the input" | `GF:docs/validation.md:444` |
| Mass assignment: "Don't validate input into the model struct itself, because then the request may set every field of the model." | `GF:docs/validation.md:134` |
| Errors: `web.Fail(err)` redirects browser forms back with errors and old input; JSON and `api` routes get `422` | `GF:docs/validation.md:268-275` |
| JSON error body: a `message` with the first error and a count, and an `errors` object keyed by dotted path | `GF:docs/validation.md:277-287` |
| Rule count in the "Available rules" tables: 81 rows (table rows whose first cell is code) | Counted in `GF:docs/validation.md:951-1580` |
| Precognition (live validation) arrived in v0.4.0 | `GF:CHANGELOG.md` v0.4.0 "Added" |
| No third-party validation library: `go.mod` has none | `GF:go.mod:5-25` |

## Database, models, migrations

| Fact | Source |
| --- | --- |
| The query builder "binds every value as a parameter" on PostgreSQL, MySQL, MariaDB or SQLite | `GF:docs/queries.md:36` |
| Raw pieces: `SelectRaw`, `WhereRaw`, `HavingRaw` bind a value for each `?` | `GF:docs/queries.md:767-773` |
| "Laravel quotes every name you pass to `Select`" | `GF:docs/queries.md:221` |
| Rows map to structs by snake-case field name; `db` tag overrides; pointer fields for `NULL` | `GF:docs/database.md:404` |
| Models are plain structs; relationships use a `model:"belongs_to"` tag | blog-go:114-135 |
| Generic builders: `model.Query[models.Post]().WhereGe("votes", 10).With("user").Get(r)` | blog-go:140-147 |
| "Laravel validates every column name against the model's schema when you build the query and panics immediately on a typo" | `GF:docs/models.md:472` |
| A misspelled relationship name panics and lists the model's relationships | `GF:docs/model-relationships.md:140` |
| No lazy loading: reading an unloaded `belongs_to` field panics with a nil pointer; an unloaded `has_many` reads as empty | `GF:docs/model-relationships.md:910` |
| No code generation: no `go:generate` line in the framework | `grep -rl go:generate GF` (no match) |
| Migrations are Go functions registered in `migrations.All` by name | `GA:database/migrations/migrations.go:5-10` |
| "Migrations compile into your application's binary" | `GF:docs/migrations.md:26` |
| Each migration and its `migrations` row run in one transaction; PostgreSQL and SQLite roll back cleanly | `GF:docs/migrations.md:77` |
| MySQL and MariaDB commit on DDL, so "keep each table change in its own migration" | `GF:docs/migrations.md:79` |
| "Migrations only run forward: there's no `down` function or rollback command." | `GF:docs/migrations.md:115` |
| "never edit or rename it: an edited migration won't run again, and a renamed migration will run a second time" | `GF:docs/migrations.md:126` |
| `NoTransaction: true` per migration; such a migration must be safe to run twice | `GF:docs/migrations.md:134-160` |
| `migrate` and `migrate:fresh` ask to confirm when `APP_ENV` is `production` or unset; `--force` skips | `GF:docs/migrations.md:254` |
| Schema dumps embed in the binary (`database/schema`) | `GF:docs/migrations.md:334-344` |
| Lost connections: MySQL/MariaDB ping after 1 s idle; reads and writes retried once outside transactions; "the retry can apply it twice" | `GF:CHANGELOG.md` Unreleased |

## Generated app

| Path | Holds | Source |
| --- | --- | --- |
| `main.go` | `laravel.Run(bootstrap.Options())` | `GA:main.go:9-11` |
| `bootstrap/app.go` | Routes, middleware, views, drivers, migrations, schema, seeders, commands, schedule, listeners, jobs, services | `GA:bootstrap/app.go:24-54` |
| `routes/` | `web.go`, `api.go`, `channels.go` | `GA:AGENTS.md:8` |
| `handlers/`, `models/`, `services/`, `commands/`, `jobs/`, `events/`, `listeners/` | One folder per kind | `GA:AGENTS.md:9-14` |
| `database/` | Migrations, seeders, factories, schema dumps | `GA:AGENTS.md:15` |
| `resources/js/pages/` | Inertia React pages (TypeScript) | `GA:AGENTS.md:16` |
| `tests/feature/`, `tests/tests.go` | Feature tests; `tests.New(t)` | `GA:AGENTS.md:17`, `GA:tests/tests.go:11-33` |
| `.agents/skills/` | 8 skills: writing apps, database and models, validation and input, auth, queues and workflows, testing, Inertia, upgrading | `GA:AGENTS.md:41-48` |
| `AGENTS.md`, `CLAUDE.md` | `CLAUDE.md` is `@AGENTS.md` | `GA:CLAUDE.md:1` |
| `.air.toml` | Live reload with `air` | `GA:.air.toml:1-16` |
| `go.mod` | `module app`, `go 1.27`, `ignore ./node_modules`, `require go.laravel.com v0.4.0` | `GA:go.mod:1-7` |
| `package.json` | Inertia 3.8, React 19.3, Tailwind 4.3, TypeScript 5.9, Vite+ (`vp check`, `vp build`) | `GA:package.json:8-27` |
| `vite.config.ts` | Lint with `denyWarnings`, `typeAware`, `typeCheck`; format width 120, tab 4, single quotes | `GA:vite.config.ts:8-17` |
| No `.github/` | The skeleton ships no CI workflow | `GA` file list |

The new-app command:
`laravel new example-app --go`, after `curl -fsSL https://laravel.com/install.sh | sh` (blog-go:491-492).

## CLI commands

Built-in commands, by `Name()` in the framework source:

| Group | Commands | Source |
| --- | --- | --- |
| App | `serve`, `route:list`, `event:list`, `key:generate`, `vendor:publish` | `GF:builtin.go:110,153,321,409`, `GF:vendor_publish.go:20` |
| Generators | `make:migration`, `make:job`, `make:command` | `GF:migrate.go:266`, `GF:make_job.go:30`, `GF:make_command.go:31` |
| Database | `migrate`, `migrate:fresh`, `migrate:status`, `schema:dump`, `db:seed` | `GF:migrate.go:52-55,148,166`, `GF:seed.go:56` |
| Cache | `cache:clear`, `cache:prune` | `GF:builtin.go:468,494` |
| Queues | `queue:work`, `queue:retry`, `queue:retry-batch`, `queue:failed`, `queue:forget`, `queue:flush`, `queue:clear`, `queue:restart`, `queue:pause`, `queue:continue`, `queue:prune-batches` | `GF:queue_commands.go:62`, `GF:docs/queues.md` |
| Schedule | `schedule:run`, `schedule:work`, `schedule:list`, `schedule:interrupt`, `schedule:clear-cache` | `GF:schedule_commands.go:136` |
| Workflows | `workflow:list`, `workflow:show`, `workflow:cancel`, `workflow:retry`, `workflow:recover`, `workflow:prune` | `GF:workflows.go:125` |
| Other | `search:import`, `search:index`, `search:flush`, `search:delete-index`, `feature:purge`, `reverb:start` | `GF:docs/search.md`, `GF:docs/feature-flags.md`, blog-go:425 |

## Testing helpers

| Fact | Source |
| --- | --- |
| `tests.New(t)` builds the app and returns a client; requests go through middleware and routing without a server | `GF:docs/testing.md:44-62` |
| The skeleton's test env: `BCRYPT_ROUNDS=4`, `QUEUE_CONNECTION=sync`, `CACHE_STORE=memory`, `SESSION_DRIVER=memory`, `MAIL_MAILER=log`, `OTEL_SDK_DISABLED=true`, and more | `GA:tests/tests.go:12-28` |
| "each test package borrows a numbered copy of a test database", e.g. `laravel_test_1` | `GF:docs/testing.md:826` |
| "Each client runs in a transaction that's never committed"; app transactions become savepoints | `GF:docs/testing.md:832` |
| Fakes: `broadcasttest`, `eventtest`, `httpclienttest`, `mailtest`, `notificationtest`, `processtest`, `queuetest`, `slacktest`, `smstest` | `GF:docs/testing.md:948-956` |
| "An application holds one fake of each kind, so a second call to the same package's `New` for one client fails the test." | `GF:docs/testing.md:961` |
| Time travel and a controllable clock per test | `GF:docs/testing.md:1044`, blog-go:473 |

## Engineering setup

| Fact | Source |
| --- | --- |
| Framework CI is one workflow, `Tests`, on push to `0.x` and on pull requests | `GF:.github/workflows/tests.yml:1-6` |
| `permissions: contents: read` | `GF:.github/workflows/tests.yml:8-9` |
| Service containers: `pgvector/pgvector:pg18`, `mysql:8.4`, `redis:7`, `softwaremill/elasticmq-native:1.7.1`; MinIO by `docker run` | `GF:.github/workflows/tests.yml:14-45` |
| Actions pinned by tag: `actions/checkout@v4`, `actions/setup-go@v5` | `GF:.github/workflows/tests.yml:50-51` |
| `- run: test -z "$(gofmt -l .)"` | `GF:.github/workflows/tests.yml:54` |
| `- run: go vet ./...` | `GF:.github/workflows/tests.yml:55` |
| `- run: go run honnef.co/go/tools/cmd/staticcheck@2026.2.2 ./...` | `GF:.github/workflows/tests.yml:56` |
| `- run: go test -race ./...` | `GF:.github/workflows/tests.yml:58` |
| No `.golangci.yml`, `Makefile`, `AGENTS.md`, `CLAUDE.md` or `SECURITY.md` in the framework repository | `find GF` |
| A trace-leak test plants marker values in each traced path and fails if an exported span holds one | `GF:tracing_policy_test.go:53-54,108` |
| The log-export policy is shared with the Rust port: "The fields a framework log line may export, shared with Laravel for Go." | `RF:tests/tracing_policy.rs:65` |
| Hot-path benchmarks: routing (static, param), JSON API and web, end-to-end article show, list, create | `GF:hotpath_bench_test.go:286-405` |
| Releases: `v*` tags on `laravel/go-framework`; notes in `CHANGELOG.md` with an "Unreleased" section | `GF:CHANGELOG.md:1-3` |
| Contributions: "This repository doesn't accept pull requests from outside contributors." | `GF:CONTRIBUTING.md:7` |
| "When the Laravel team labels the issue `approved`, an agent picks it up and labels it `in progress`. The agent makes the change and opens a pull request" | `GF:CONTRIBUTING.md:11` |
| Security policy: the org-wide `SECURITY.md`; report to `security@laravel.com`; "Security fixes are provided for the currently maintained version" | `ORG:SECURITY.md:7,11` |
| The skeleton's agent rules: "Check the installed framework docs first. Never guess Laravel for Go APIs from Laravel PHP or other Go frameworks" | `GA:AGENTS.md:31` |
| "no speculative repositories or abstract wrappers" | `GA:AGENTS.md:34` |
| Docs path for agents: `go list -m -f '{{.Dir}}/docs' go.laravel.com` | `GA:.agents/skills/writing-laravel-go-apps/scripts/docs-path.sh:4` |
| Skill rule: "Use `numeric.Decimal` (never `float64`) for money and exact decimal values." | `GA:.agents/skills/validation-and-input/SKILL.md:19` |
| Skill rule: "Never validate directly into a model struct" | `GA:.agents/skills/validation-and-input/SKILL.md:17` |
| Skill rule: "Never hardcode auto-increment IDs like `1` in assertions" | `GA:.agents/skills/testing-laravel-go-apps/SKILL.md:98` |
| Upgrades are an agent skill: bump `go.mod`, read the module's `docs/upgrade.md`, apply breaking changes, then `gofmt`, `go vet`, `go test`, `route:list` | `GF:docs/upgrading.md:37-41` |

## Direct dependencies (`GF:go.mod:5-25`)

| Module | Version |
| --- | --- |
| `github.com/gabriel-vasile/mimetype` | v1.4.16 |
| `github.com/gertd/go-pluralize` | v0.2.1 |
| `github.com/go-sql-driver/mysql` | v1.10.1 |
| `github.com/google/go-cmp` | v0.7.0 |
| `github.com/jackc/pgx/v5` | v5.12.0 |
| `github.com/joho/godotenv` | v1.5.1 |
| `github.com/redis/go-redis/v9` | v9.23.0 |
| `github.com/rs/cors` | v1.11.1 |
| `go.opentelemetry.io/otel` | v1.47.0 |
| `go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp` | v1.47.0 |
| `go.opentelemetry.io/otel/sdk` | v1.47.0 |
| `go.opentelemetry.io/otel/trace` | v1.47.0 |
| `go.opentelemetry.io/proto/otlp` | v1.11.0 |
| `golang.org/x/crypto` | v0.59.0 |
| `golang.org/x/net` | v0.62.0 |
| `golang.org/x/sys` | v0.50.0 |
| `golang.org/x/term` | v0.48.0 |
| `google.golang.org/protobuf` | v1.36.12 |
| `modernc.org/sqlite` | v1.62.0 |

The skeleton requires only `go.laravel.com v0.4.0` directly (`GA:go.mod:7`).

## Claims (claimed, not measured here)

| Claim, verbatim | Source |
| --- | --- |
| "Laravel Go delivers an order-of-magnitude jump in performance over Laravel PHP." | blog-go:19 |
| "it trades a bit of the "magic" syntax, macros, and raw top-end speed (barely!) for very similar real-world speed and throughput, while giving you super fast compile times, much less disk space usage" | blog-go:21 |
| "Laravel Go is 100% idiomatic Go." | blog-go:21 |
| "Every column and relationship name is checked against the model's fields when you build the query, panicking during tests with the list of valid names if you mistype one." | blog-go:149 |
| "humans will increasingly neither write nor manually read application code at scale" | blog-go:11 |
| The benchmark post shows Laravel Go only in interactive charts; its text gives no Laravel Go number | [benchmark post](https://laravel.com/blog/laravel-rust-benchmark), lines 7, 39, 57 |
| Under heavy load "Beego and Laravel Go ... response times spread out"; the author points to `database/sql` handing connections to a random waiter, unconfirmed | benchmark post, line 57 |
