# Laravel for Rust

What Laravel's Rust port ships, how it works, and how its own repositories are set up.

- **Repositories:** `RA` is the app skeleton `laravel/rust`. `RF` is the framework `laravel/rust-framework`, crate `laravel-rust` (library name `laravel`).
  `RA:path:line` and `RF:path:line` are lines at the SHAs in [README.md](README.md).
- **Web pages, read as Markdown on 2026-12-20:** `rust-page:line` is [laravel.com/rust](https://laravel.com/rust);
  `blog-rust:line` is [the launch post](https://laravel.com/blog/introducing-laravel-for-rust);
  `bench:line` is [the benchmark post](https://laravel.com/blog/laravel-rust-benchmark).
- **Docs:** the framework ships its docs in `RF:docs/`. They match `https://laravel.com/rust/docs`.

## Identity

| Fact | Source |
| --- | --- |
| "Laravel Rust is in beta" | blog-rust:3 |
| Launch post dated December 1, 2026 | blog-rust:5 |
| The docs site labels it "Laravel Rust (0.x)" | `https://laravel.com/docs`, read 2026-12-20 |
| Latest release `v0.4.0`, 2026-12-16, on both repositories; earlier `v0.3.0` 2026-12-08, `v0.2.0` 2026-12-04 | `gh api repos/laravel/{rust,rust-framework}/releases` |
| `laravel/rust`: 3,764 stars, 192 forks, MIT, created 2026-10-05, pushed 2026-12-18 | `gh api repos/laravel/rust`, 2026-12-20 |
| `laravel/rust-framework`: 1,408 stars, 314 forks, MIT, created 2026-10-05, pushed 2026-12-18 | `gh api repos/laravel/rust-framework`, 2026-12-20 |
| crates.io `laravel-rust`: first published 2026-11-29, max version 0.4.0, 328,052 downloads | `crates.io/api/v1/crates/laravel-rust`, 2026-12-20 |
| The crates.io name `laravel` belongs to an unrelated 2022 crate ("Laravel Zero Downtime", v0.1.4) | `crates.io/api/v1/crates/laravel` |
| Workspace: version 0.4.0, edition 2024, `rust-version = "1.99"`, MIT | `RF:Cargo.toml:231-235` |
| "Laravel needs Rust 1.99 or later." | `RF:docs/installation.md:29` |
| 16 internal crates (`crates/*`) and 8 proc-macro crates (`macros/*`), each pinned to `=0.4.0` | `RF:Cargo.toml:229,243-266` |
| Default features: `inertia`, `minijinja`; database drivers, `redis`, `sqs`, `ses`, `s3`, `reverb`, `search`, `ai`, `opentelemetry` are opt-in | `RF:Cargo.toml:94-123` |
| "Laravel Rust is built end-to-end on [Axum] and [Tokio]" | blog-rust:23 |
| "Today, Laravel Rust is near feature parity to Laravel PHP, and the small gaps that remain will be closed within the coming weeks." | blog-rust:15 |

## Components

"Wraps" names the crate underneath, with the version requirement from `RF:Cargo.toml` `[workspace.dependencies]`.

| Laravel component | Ported | Rust path | Wraps | Source |
| --- | --- | --- | --- | --- |
| Routing | Yes | `laravel::Router`, `crates/http` | `axum` 0.8; `matchit = "=0.8.4"` "so route conflicts are detected exactly as Axum would" | `RF:Cargo.toml:278,317-318` |
| HTTP server | Yes | `crates/http` | `hyper` 1.6, `tokio` 1, `tower` 0.5, `tower-http` 0.7 (cors, fs) | `RF:Cargo.toml:304,356-358` |
| Handlers, extractors | Yes | `Valid<T>`, `Query<T>`, `Params<T>`, `Inject<T>`, models, `Authenticated<User>` | axum extractors | `RF:docs/handlers.md:107-117` |
| Validation | Yes | `#[laravel::input]`, `#[validate(...)]`, `laravel::validation` | Own derive macros `Validate`, `QueryInput` on `syn`; `serde` for input | `RF:macros/validation/src/lib.rs:9,14` |
| Query builder, raw SQL | Yes | `laravel::db`, `crates/database` | Own builder; `db::query!` macro | `RF:docs/queries.md`, blog-rust:168-182 |
| PostgreSQL driver | Yes (feature `database-postgres`) | `crates/database` | `tokio-postgres` 0.7.18, `tokio-postgres-rustls` 0.14 | `RF:Cargo.toml:107,352-353` |
| MySQL, MariaDB driver | Yes (feature `database-mysql`) | `crates/database` | `mysql_async` 0.37.1 | `RF:Cargo.toml:109,323` |
| SQLite driver | Yes (feature `database-sqlite`) | `crates/database` | `rusqlite` 0.43.0, `bundled` | `RF:Cargo.toml:105,337` |
| ORM (Eloquent) | Yes | `#[model]`, `laravel::model` | Own proc macros (`macros/model`) | `RF:docs/models.md:49-51` |
| Schema builder, migrations | Yes | `laravel::db::migrations!`, `tx.schema()` | Own code | `RA:src/app.rs:8`, `RA:database/migrations/0001_01_01_000000_create_users_table.rs:3-15` |
| Pagination, seeding, factories | Yes | `laravel::model::factory`, seeders | `fake` 5.1 for fake data | `RF:Cargo.toml:296`, `RA:src/models/user.rs:21-37` |
| Redis | Yes (feature `redis`) | `laravel::redis`, `crates/redis` | `redis` 1.7 | `RF:Cargo.toml:111,333` |
| Config, `.env` | Yes | `laravel::config::Section`, `#[env(...)]` | `dotenvy` 0.15 | `RF:Cargo.toml:294`, `RF:docs/container.md:37-44` |
| Service container | Yes | `Inject<T>`, `laravel::resolve` | Own code | `RF:docs/container.md:22-28` |
| Console (Artisan) | Yes | `crates/console` | `clap` 4.5, `comfy-table` 7.2, `console` 0.16 | `RF:Cargo.toml:287-290` |
| Prompts | Yes, in console | `crates/console` | `cliclack` 0.5 | `RF:Cargo.toml:288` |
| Queues | Yes | `#[derive(Queueable)]`, `#[job]`, `crates/queue` | database; `redis`; `aws-sdk-sqs` 1.115 for `sqs` and `cloud` | `RF:docs/queues.md:99-104`, `RF:Cargo.toml:276` |
| Cache | Yes | `crates/cache` | memory, database, redis, failover, discard | `RF:docs/cache.md:55-59` |
| Session, cookies | Yes | `laravel::session` | `cookie` 0.18; drivers database, redis, file, cookie (default), memory | `RF:docs/session.md:26-34`, `RF:Cargo.toml:291` |
| Mail | Yes | `#[derive(Mailable)]`, `laravel::mail` | `mail-builder` 2; `aws-sdk-sesv2` for `ses`; `resend`, `log`, `failover` | `RF:docs/mail.md:55-58`, `RF:Cargo.toml:275,316` |
| Notifications, Slack, SMS | Yes | `crates/notifications` | Own code | `RF:docs/notifications.md` |
| Logging | Yes | `laravel::log` | `tracing` 0.1, `tracing-subscriber` 0.3, `tracing-appender` 0.2 | `RF:Cargo.toml:359-363` |
| Views, Blade | Yes, as Jinja templates | `laravel::view` | `minijinja` 2 | `RF:docs/views.md:23`, `RF:Cargo.toml:321` |
| Vite | Yes | `laravel-vite-rust` crate | `laravel-vite-rust` 0.1.1 | `RF:Cargo.toml:313` |
| Inertia | Yes (default feature) | `laravel::inertia` | `inertia-laravel-rust` 0.1.2 | `RF:Cargo.toml:98-99,308` |
| Authentication | Yes | `laravel::auth`, `#[derive(Authenticatable)]` | Own code | `RA:src/models/user.rs:6-8` |
| Authorization (policies) | Yes | `#[policy]` structs | Own code | `RA:AGENTS.md:44` |
| Hashing | Yes, bcrypt only | `laravel::hash`, `PasswordHash` | `bcrypt` 0.19 | `RF:docs/hashing.md:14`, `RF:Cargo.toml:282` |
| Encryption | Yes | `laravel::crypt` | `aes` 0.9, `aes-gcm` 0.11, `cbc` 0.2, `hmac` 0.13 | `RF:docs/encryption.md:18,33`, `RF:Cargo.toml:268-269,286,300` |
| Email verification, password reset | Yes | `laravel::auth` | Own code | `RF:docs/verification.md`, `RF:docs/passwords.md` |
| Socialite | Yes, as social login (Google, GitHub, Microsoft) | social login | Own code | rust-page:27 |
| Pennant | Yes, as feature flags | `crates/feature` | Own code | `RF:docs/feature-flags.md` |
| Scout / Search | Yes (feature `search`) | `laravel::search`, `crates/search` | `database` engine | `RF:Cargo.toml:118-119` |
| Broadcasting, Reverb | Yes; local Reverb server (feature `reverb`) | `#[event(broadcast(...))]`, `crates/reverb` | `tokio-tungstenite` 0.29 | `RF:Cargo.toml:112-113,355` |
| Events | Yes | `#[derive(Event)]`, `crates/events` | Own code | rust-page:193-201 |
| Task scheduling | Yes | `crates/schedule` | `cronexpr` 2 | `RF:Cargo.toml:292` |
| Concurrency | Yes, as tasks | `laravel::task` (`try_join!`, `select!`, `spawn_blocking`, `background`) | `tokio` | blog-rust:204 |
| HTTP client | Yes | `laravel::http::client`, `crates/client` | `reqwest` 0.13 | `RF:Cargo.toml:335` |
| File storage | Yes | `laravel::storage` | local disks (`cap-std` 4); `aws-sdk-s3` (feature `s3`) | `RF:Cargo.toml:96,274,285` |
| Dates and time | Yes | `laravel::time` | `jiff` 1.0 | `RF:Cargo.toml:312` |
| Precognition | Yes | `RF:docs/validation.md` "Live validation with Precognition" | Own code | `RF:docs/validation.md:639` |
| Head metadata (Laravel Head) | Yes | `RF:docs/head.md` | Own code | `https://laravel.com/rust/docs.md` |
| AI SDK | In the repository docs, behind feature `ai`; not in the laravel.com Rust docs index | `laravel::ai`, `crates/ai` | Own code | `RF:docs/documentation.md:70`, `RF:Cargo.toml:120-121` |
| Tracing (OpenTelemetry) | New: no PHP page (feature `opentelemetry`) | `laravel::tracing` | `opentelemetry` 0.33, `tracing-opentelemetry` 0.34 | `RF:Cargo.toml:122-123,325-328,362` |
| Durable workflows | New: no PHP page | `#[workflow]`, `crates/workflow` | Own code, runs on queue workers | blog-rust:291 |
| Package development | Yes | `RF:docs/packages.md` | Own code | `https://laravel.com/rust/docs.md` |
| Testing helpers | Yes | `#[laravel::test]`, `laravel::testing` | `tokio` test runtime | `RA:tests/api.rs:3-9` |
| Localization, Collections, Contracts, Facades | No guide in the docs index | — | — | `https://laravel.com/rust/docs.md` |
| MCP, Boost, Converse | No guide in the docs index | — | — | `https://laravel.com/rust/docs.md` |
| Sanctum, Passport, Fortify | No guide in the docs index | — | — | `https://laravel.com/rust/docs.md` |
| Horizon, Pulse, Telescope | No guide in the docs index | — | — | `https://laravel.com/rust/docs.md` |
| Cashier, Dusk, Envoy, Octane, Sail, Pint, MongoDB, images | No guide in the docs index | — | — | `https://laravel.com/rust/docs.md` |

## Validation

| Fact | Source |
| --- | --- |
| `#[laravel::input(fills = Post)]` "derives `Deserialize` and `Validate`" and lets the struct save to a `Post` | `RF:docs/validation.md:68` |
| Rules are field attributes: `#[validate(required, max_length(255), unique(Post::title))]` | `RF:docs/validation.md:75-83` |
| "a handler that validates a type without `anyone`, `authenticated`, or an [`authorize` function] doesn't compile" | `RF:docs/validation.md:87` |
| "A `String` field accepts only text, and a number field like `u32` accepts only numbers that fit it, so you don't need rules for the type." | `RF:docs/validation.md:89` |
| Binding: the handler takes `Valid<T>`; it "must be the handler's last argument, because it reads the request's body" | `RF:docs/validation.md:94` |
| "Your `store` handler only runs when the input fits the struct and passes every rule." | `RF:docs/validation.md:109` |
| A fill struct "lists the only columns a request may write. Laravel ignores any submitted field that the struct doesn't declare" | `RF:docs/validation.md:112` |
| `authorize` runs before validation; `false` gives `403` "This action is unauthorized." | `RF:docs/validation.md:514` |
| "The field's type must match the column's type, so a `String` field with `exists(Category::id)` doesn't compile." | `RF:docs/validation.md:1363` |
| Conditional rules name fields by Rust name; "every segment of a field path is checked at compile time, so a misspelled field won't compile" | `RF:docs/validation.md:1696` |
| `Sometimes<T>` separates omitted from `null`; `Password` and `PasswordHash` keep secrets out of logs and JSON | blog-rust:86 |
| "Declare password fields in your forms as `Password` rather than `String`. Its debug output is `Password([redacted])`" | `RF:docs/hashing.md:68` |
| Rule count in the "Available rules" tables: 79 rows (table rows whose first cell is code) | Counted in `RF:docs/validation.md:1045-1631` |
| No third-party validation crate: `validator` and `garde` are absent from `Cargo.lock` | `RF:Cargo.lock` |

## Database, models, migrations

| Fact | Source |
| --- | --- |
| Models check "column names, relationships, and types at compile time" | `RF:docs/models.md:49` |
| "`#[model]` generates a typed column constant for every field on your struct"; comparing against the wrong type fails at compile time | `RF:docs/models.md:498` |
| Typed columns come from the struct, not from reading the database: the docs describe no build-time schema check | `RF:docs/models.md:498-544` |
| `create!` / `update!`: "misspelled columns and mismatched types fail to compile" | `RF:docs/models.md:1359` |
| Raw SQL: `db::raw!` beside typed columns | `RF:docs/models.md:544` |
| `db::query!` captures (`{email}`, `{...ids}`) become bound parameters, "never concatenates values into your SQL string" | blog-rust:182, `RF:docs/database.md:327-335` |
| "Relationships are never lazy-loaded behind the scenes." | `RF:docs/model-relationships.md:86` |
| No `sqlx`, `diesel`, `sea-orm` or `sea-query` in `Cargo.lock` | `RF:Cargo.lock` |
| "Migrations compile into your application's binary" | `RF:docs/migrations.md:27` |
| "Migrations are forward-only: there is no `down` function or rollback command." | `RF:docs/migrations.md:95` |
| "The `migrations!` macro reads that directory at compile time, embeds every `.rs` file directly inside it" | `RF:docs/migrations.md:260` |
| Cargo misses new migration files, so the app's `build.rs` prints `cargo::rerun-if-changed=database/migrations` | `RF:docs/migrations.md:265-270`, `RA:build.rs:1-4` |
| `migrate` and `migrate:fresh` ask to confirm when `APP_ENV` is `production` or unset | `RF:docs/migrations.md:231` |
| Lost connections: ping after 1 s idle; reads and writes retried once outside transactions; "the retry can apply it twice" | `RF:CHANGELOG.md` Unreleased |

## Routing and URLs

| Fact | Source |
| --- | --- |
| Links name the handler: `route!(users::show, 1)?` | `RF:docs/routing.md:339-342` |
| Launch post: "renaming a path never leaves broken string URLs behind and is checked at compile time" | blog-rust:49 |
| Docs: "`route!` returns a `laravel::Result` because the handler might not be registered on a route, or a required parameter might be missing" | `RF:docs/urls.md:45` |

## Generated app

| Path | Holds | Source |
| --- | --- | --- |
| `src/main.rs` | `mimalloc` global allocator; `app::configure().run()` | `RA:src/main.rs:3-9` |
| `src/app.rs` | `Application::configure()`: migrations, schema, auth, routing, middleware | `RA:src/app.rs:8-30` |
| `src/routes/`, `src/http/handlers/`, `src/http/middleware/`, `src/models/`, `src/config/`, `src/console/`, `src/events/`, `src/listeners/` | One folder per kind | `RA:AGENTS.md:7-14` |
| `database/migrations/`, `build.rs` | Migrations and the rerun hints | `RA:AGENTS.md:15`, `RA:build.rs:1-4` |
| `src/testing.rs`, `tests/` | Test app with env overrides and `refresh_database()` | `RA:src/testing.rs:9-29` |
| `.agents/skills/` | 9 skills, including `ai-sdk` | `RA:AGENTS.md:41-49` |
| `AGENTS.md`, `CLAUDE.md` | `CLAUDE.md` is `@AGENTS.md` | `RA:CLAUDE.md:1` |
| `Cargo.toml` | `laravel-rust = { version = "0.4", features = ["database-postgres", "redis", "sqs"] }`, `rust-version = "1.99"` | `RA:Cargo.toml:5,13` |
| `Cargo.lock` | Not committed | `RA` file list |
| `.github/` | `ci.yml` and `dependabot.yml` | `RA:.github/` |

## CLI commands

Built-in commands, by `#[command(name = ...)]` in the framework source and the docs:

| Group | Commands | Source |
| --- | --- | --- |
| App | `serve`, `route:list`, `event:list`, `key:generate` | `RF:src/foundation/commands.rs:43,75` |
| Generators | `make:migration` only | `RF:src/db/commands.rs:33` |
| Database | `migrate`, `migrate:fresh`, `migrate:status`, `schema:dump`, `db:seed` | `RF:src/db/commands.rs:136` |
| Cache | `cache:clear`, `cache:prune` | `RF:docs/cache.md` |
| Queues | `queue:work`, `queue:retry`, `queue:retry-batch`, `queue:failed`, `queue:forget`, `queue:flush`, `queue:clear`, `queue:restart`, `queue:pause`, `queue:continue`, `queue:prune-batches` | `RF:docs/queues.md` |
| Schedule | `schedule:run`, `schedule:work`, `schedule:list`, `schedule:interrupt`, `schedule:clear-cache` | `RF:docs/scheduling.md` |
| Workflows | `workflow:list`, `workflow:show`, `workflow:cancel`, `workflow:retry`, `workflow:recover`, `workflow:prune` | `RF:docs/workflows.md` |
| Other | `search:import`, `search:index`, `search:flush`, `search:delete-index`, `feature:purge`, `reverb:start` | `RF:docs/search.md`, `RF:Cargo.toml:112` |

## Testing helpers

| Fact | Source |
| --- | --- |
| `#[laravel::test] async fn ...(app: Application)`; `app.get(...)` runs through real routes without a server | `RA:tests/api.rs:3-9` |
| "Each test runs with isolated services, clock, and memoized values so concurrent tests never interfere." | `RF:docs/testing.md:95` |
| "Cargo runs your tests in parallel, and `cargo nextest run` works too." | `RF:docs/testing.md:108` |
| "Each test borrows a numbered copy of that database (`laravel_test_1`, for example)" | `RF:docs/testing.md:766` |
| "Each test runs in a transaction that's never committed" | `RF:docs/testing.md:774` |
| Fakes: `queue::fake`, `mail::fake` and others | `RA:AGENTS.md:35` |
| "Read the current time with `laravel::now()` rather than `ZonedDateTime::now()` or `SystemTime::now()` so tests can control it." | `RF:docs/testing.md:1042` |
| The skeleton's test env matches the Go skeleton's 14 overrides (`BCRYPT_ROUNDS=4`, `QUEUE_CONNECTION=sync`, ...) | `RA:src/testing.rs:13-26`, `GA:tests/tests.go:14-27` |

## Engineering setup

| Fact | Source |
| --- | --- |
| Lints, verbatim: `[workspace.lints.rust]` `missing_debug_implementations = "warn"` | `RF:Cargo.toml:376-377` |
| `[workspace.lints.clippy]` `all = { level = "warn", priority = -1 }` | `RF:Cargo.toml:379-380` |
| Plus clippy `cast_lossless`, `cloned_instead_of_copied`, `format_collect`, `format_push_string`, `inefficient_to_string`, `missing_errors_doc`, `missing_panics_doc`, `needless_pass_by_value`, `redundant_clone`, `return_self_not_must_use`, `unnecessary_wraps`, all `"warn"` | `RF:Cargo.toml:381-391` |
| `rustfmt.toml`: `max_width = 120` (framework and skeleton) | `RF:rustfmt.toml:1`, `RA:rustfmt.toml:1` |
| No `clippy.toml`, `deny.toml`, `rust-toolchain.toml`, `AGENTS.md` or `SECURITY.md` in the framework repository | `find RF` |
| CI `Lint`: `cargo fmt --all -- --check`; `cargo clippy --workspace --all-targets --all-features -- -D warnings` | `RF:.github/workflows/ci.yml:30-38` |
| CI `Minimal features`: `cargo check --no-default-features --all-targets` | `RF:.github/workflows/ci.yml:52-53` |
| CI `Unit & doctests`: `cargo test --workspace --all-features --lib --bins`, then `--doc` | `RF:.github/workflows/ci.yml:67-71` |
| CI suites with service containers: core and validation, database (PostgreSQL 18, MySQL 8.4, MariaDB 11.7), HTTP (with MinIO), queue (with ElasticMQ) | `RF:.github/workflows/ci.yml:73-335` |
| CI: `permissions: contents: read`; PR runs cancel in progress; actions pinned by tag (`actions/checkout@v7`, `dtolnay/rust-toolchain@stable`, `Swatinem/rust-cache@v2`) | `RF:.github/workflows/ci.yml:8-13,24-33` |
| No `cargo deny`, `cargo audit` or MSRV job in CI | `RF:.github/workflows/ci.yml` |
| Compile-depth regression tests: the crate "halves the limit" of rustc's recursion so deep futures and relation cycles fail there first | `RF:tests/future_depth.rs:1-4`, `RF:tests/relation_cycles.rs:1-7` |
| Trace-leak test: planted values must not appear in exported spans; a second test reads the framework source for log lines | `RF:tests/tracing_policy.rs:1-5` |
| Release: `scripts/release <version>` sets the workspace version, pins internal crates to `=<version>`, commits, and runs `cargo publish` in dependency order, retrying on rate limits | `RF:scripts/release:2-16` |
| crates.io shows the 0.4.0 publish by a user token; `trustpub_data` is null | `crates.io/api/v1/crates/laravel-rust`, `versions[0]` |
| Docs ship in the crate: "Keep `docs/` so applications can read the guides for their installed version offline" | `RF:Cargo.toml:14` |
| Doc tests in internal crates run through `scripts/rustdoc`, which points `laravel::` paths at the facade crate | `RF:.cargo/config.toml:3-5`, `RF:scripts/rustdoc:2-8` |
| Contributions: no outside pull requests; an agent opens the pull request once the team labels the issue `approved` | `RF:CONTRIBUTING.md:7-11` |
| Security policy: the org-wide `SECURITY.md`; report to `security@laravel.com` | `ORG:SECURITY.md:11` |
| Skeleton CI: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` against `postgres:18-alpine`; frontend `npm ci`, `types:check`, `check`, `build` | `RA:.github/workflows/ci.yml:45-79` |
| Skeleton Dependabot: `github-actions` only, weekly, `cooldown: default-days: 5`, one group | `RA:.github/dependabot.yml:1-12` |
| Skeleton `.editorconfig`: LF, 4-space indent, final newline, trim trailing whitespace except Markdown | `RA:.editorconfig:1-12` |
| Agent rule: "Never guess Laravel for Rust APIs from Laravel PHP or other Rust frameworks" | `RA:AGENTS.md:31` |
| The docs-path script runs `cargo metadata` (offline first) to find the installed crate's `docs/` | `RA:.agents/skills/writing-laravel-rust-apps/scripts/docs-path.mjs:12-24` |

## Direct dependencies of `laravel-rust`

From `RF:Cargo.toml:125-203`; requirements from `[workspace.dependencies]` (`RF:Cargo.toml:268-368`).
"opt" marks an optional dependency.

| Crate | Requirement |
| --- | --- |
| `anyhow` | 1 |
| `aws-sdk-s3` (opt) | 1 |
| `aws-sdk-sqs` (opt) | 1.115 |
| `aws-smithy-http-client` (opt) | 1.5 |
| `axum` | 0.8 |
| `base64` | 0.23 |
| `bcrypt` | 0.19 |
| `bytes` | 1 |
| `clap` | 4.5 |
| `comfy-table` | 7.2 |
| `console` | 0.16 |
| `cookie` | 0.18 |
| `fake` (opt) | 5.1 |
| `futures-util` | 0.3 |
| `getrandom` | 0.4 |
| `hex` | 0.4 |
| `hmac` | 0.13 |
| `http`, `http-body` | 1 |
| `http-body-util` | 0.1 |
| `hyper` | 1.6 |
| `hyper-util` | 0.1.5 |
| `inertia-laravel-rust` (opt) | 0.1.2 |
| `inventory` | 0.3 |
| `jiff` | 1.0.0 |
| `laravel-vite-rust` | 0.1.1 |
| `log` | 0.4 |
| `minijinja` (opt) | 2 |
| `opentelemetry`, `opentelemetry-otlp`, `opentelemetry_sdk` (opt) | 0.33 |
| `percent-encoding` | 2 |
| `regex` | 1 |
| `rustls` | 0.23 (`aws_lc_rs`, `prefer-post-quantum`) |
| `serde`, `serde_json` | 1 |
| `serde_urlencoded` | 0.7 |
| `sha1`, `sha2` | 0.11 |
| `shlex` | 2 |
| `signal-hook` (unix) | 0.3.18 |
| `subtle` | 2 |
| `thiserror` | 2 |
| `tokio` | 1 |
| `tower` | 0.5 |
| `tracing` | 0.1 |
| `tracing-appender`, `tracing-log` | 0.2 |
| `tracing-opentelemetry` (opt) | 0.34 |
| `tracing-subscriber` | 0.3 |
| `ulid` | 3 |
| `url` | 2 |
| `uuid` | 1 |

The internal crates add the database drivers, `redis`, `reqwest`, `mail-builder`, `cronexpr`, `cliclack`, `dotenvy`, `tokio-tungstenite` and others (`RF:Cargo.toml:268-368`).
`Cargo.lock` resolves 505 packages (`grep -c '^name = ' RF:Cargo.lock`).
The skeleton adds `mimalloc` 0.1, `serde` 1, `serde_json` 1, `thiserror` 2, `tokio` 1, `tracing` 0.1 (`RA:Cargo.toml:12-19`).

## Claims (claimed, not measured here)

| Claim, verbatim | Source |
| --- | --- |
| "Under identical workloads on Laravel Cloud, the same application handles 18x the peak throughput, uses an eighth of the memory, and wakes four times faster from scale-to-zero." | rust-page:340 |
| Throughput "1,774 req/s" vs "97 req/s"; median latency "62 ms" vs "78 ms"; memory "16 MB" vs "134 MB"; median wake "154 ms" vs "712 ms" | rust-page:344-347 |
| "peak throughput is the busiest 10-second window with zero failed requests during a 20-minute ramp; latency and memory are recorded at a steady 50 req/s" | rust-page:349 |
| Benchmark app: two read endpoints, 80/20 traffic split, "only 200 chirps and 10 authors", Pro 4 GiB app and MySQL instances | bench:21-27 |
| "None reached the target of 2,000 successful requests per second." | bench:39 |
| "the 95th-percentile platform restore time was 257 ms for Laravel Rust and 886 ms for Laravel PHP" | bench:105 |
| "results for more complex apps will be different to what you see in this post" | bench:23 |
| "Database column names, relationships, validated form inputs, authorization checks, and secret values are verified at compile time" | blog-rust:25 |
| "Laravel Rust runs 18x faster than Laravel PHP while using significantly less CPU and memory" | blog-rust:21 |
| "Every new Laravel Rust app ships with project instructions, focused framework skills, and version-matched Markdown docs bundled right in the crate." | rust-page:310 |
| "Column names, types, and queries are checked at compile time so schema mismatches fail the build before they reach production." | rust-page:367 |
