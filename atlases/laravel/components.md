# Components side by side

Each Laravel component in PHP 13.x, Go 0.4.0 and Rust 0.4.0.

- **Sources:** PHP from [laravel-php.md](laravel-php.md); Go from [laravel-go.md](laravel-go.md); Rust from [laravel-rust.md](laravel-rust.md).
  Each cell's source is the row for that component in those files.
- **"No guide"** means the port's docs index at `https://laravel.com/{go,rust}/docs.md` (read 2026-12-20) has no page for it.
  The code was not searched for every one of these.
- **Marks:** ✓ has a docs page. ✗ no guide. "new" has no PHP docs page.

## Core and HTTP

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Routing | ✓ | ✓ `routing`, on `net/http` `ServeMux` | ✓ on `axum` 0.8 |
| Middleware | ✓ | ✓ | ✓ |
| CSRF | ✓ | ✓ | ✓ |
| Controllers | ✓ classes | Handler packages (`handlers/`) | Handler modules (`src/http/handlers/`) |
| Requests, responses | ✓ | ✓ `web` | ✓ extractors |
| Cookies | In requests/responses | ✓ own page | ✓ own page |
| URL generation | ✓ | ✓ by route name | ✓ by handler (`route!`) |
| Session | ✓ | ✓ | ✓ |
| Validation | ✓ rule strings and arrays | ✓ `rule.Field(&f.X, ...)` pointers | ✓ `#[validate(...)]` attributes |
| Precognition | ✓ package | ✓ | ✓ |
| Error handling | ✓ | ✓ | ✓ |
| Logging | ✓ | ✓ `log/slog` | ✓ `tracing` |
| Tracing (OpenTelemetry) | ✗ | new | new |
| Service container | ✓ | ✗ typed `Services` struct | ✓ `Inject<T>` |
| Service providers, facades, contracts | ✓ | ✗ | ✗ (Rust has a Prelude page) |
| Context | ✓ | ✓ `context.Context` | ✓ |
| Request lifecycle | ✓ | ✓ | ✓ |

## Frontend

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Views | ✓ | ✓ | ✓ |
| Templates | ✓ Blade | ✓ `html/template` | ✓ MiniJinja (Jinja syntax) |
| Vite | ✓ | ✓ own page | ✓ `laravel-vite-rust` crate (no own page) |
| Inertia | Starter kits | ✓ | ✓ |
| Head metadata | ✓ Laravel Head | ✓ | ✓ |
| Starter kits | ✓ React, Svelte, Vue, Livewire | Skeleton: Inertia + React + TypeScript + Tailwind | Same skeleton frontend |

## Digging deeper

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Console (Artisan) | ✓ | ✓ | ✓ |
| Prompts | ✓ package | ✓ in console | ✓ in console (`cliclack`) |
| Broadcasting | ✓ | ✓ | ✓ |
| Reverb (WebSocket server) | ✓ package | ✓ built in, `reverb:start` | ✓ feature `reverb` |
| Cache | ✓ | ✓ | ✓ |
| Collections | ✓ | ✗ | ✗ |
| Concurrency | ✓ | ✓ `task` | ✓ `laravel::task` |
| Events | ✓ | ✓ | ✓ |
| Feature flags (Pennant) | ✓ package | ✓ | ✓ |
| File storage | ✓ Flysystem | ✓ local, S3 | ✓ local, S3 |
| Helpers, strings | ✓ | ✓ strings and numbers | ✓ strings |
| Dates and time | In helpers | ✓ | ✓ |
| Lottery | In helpers | ✓ own page | ✓ own page |
| HTTP client | ✓ Guzzle | ✓ `net/http` | ✓ `reqwest` |
| Image manipulation | ✓ | ✗ | ✗ |
| Localization | ✓ | ✗ | ✗ |
| Mail | ✓ Symfony Mailer, SMTP | ✓ Resend, SES, log, failover | ✓ Resend, SES, log, failover |
| Notifications | ✓ | ✓ | ✓ |
| Slack, SMS | Notification channels | ✓ own pages | ✓ own pages |
| Package development | ✓ | ✓ | ✓ |
| Processes | ✓ Symfony Process | ✓ | ✓ |
| Queues | ✓ | ✓ database, redis, sqs, cloud | ✓ database, redis, sqs, cloud |
| Durable workflows | ✗ | new | new |
| Rate limiting | ✓ | ✓ | ✓ |
| Search (Scout) | ✓ | ✓ | ✓ feature `search` |
| Task scheduling | ✓ | ✓ | ✓ |

## Database

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Databases | MariaDB, MySQL, PostgreSQL, SQLite, SQL Server | PostgreSQL, MySQL, MariaDB, SQLite | PostgreSQL, MySQL, MariaDB, SQLite |
| Drivers | PHP extensions | `pgx` v5, `go-sql-driver/mysql`, `modernc.org/sqlite` | `tokio-postgres`, `mysql_async`, `rusqlite` |
| Query builder | ✓ | ✓ | ✓ |
| Pagination | ✓ | ✓ | ✓ |
| Migrations | ✓ with "Rolling Back Migrations" | ✓ forward-only, compiled in | ✓ forward-only, compiled in |
| Schema builder | In migrations page | ✓ own page | ✓ own page |
| Seeding, factories | ✓ | ✓ | ✓ |
| Redis | ✓ | ✓ `go-redis` v9 | ✓ `redis` 1.7 |
| MongoDB | ✓ | ✗ | ✗ |
| ORM | ✓ Eloquent | ✓ `model`, reflection; typos panic | ✓ `#[model]`, typed columns; typos fail to compile |
| Lazy loading | ✓ by default; "Preventing Lazy Loading" turns it off | ✗ eager only | ✗ eager only |
| API resources, serialization, mutators | ✓ | ✗ | ✗ |

## Security

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Authentication | ✓ | ✓ | ✓ |
| Authorization | ✓ gates, policies | ✓ `auth.Ability` | ✓ `#[policy]` |
| Input authorization | "Authorizing Form Requests" | Optional `Authorize` method | Required: `anyone`, `authenticated` or `authorize`, else no compile |
| Email verification | ✓ | ✓ | ✓ |
| Encryption | ✓ AES-256/128 + MAC | ✓ AES CBC/GCM + MAC | ✓ AES CBC/GCM + MAC |
| Hashing | ✓ Bcrypt, Argon2 | ✓ bcrypt | ✓ bcrypt |
| Password reset | ✓ | ✓ | ✓ |
| Social login (Socialite) | ✓ 8 providers | ✓ Google, GitHub, Microsoft | ✓ Google, GitHub, Microsoft |
| Sanctum, Passport, Fortify | ✓ packages | ✗ | ✗ |

## Testing

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Runner | Pest, PHPUnit | `go test` | `cargo test`, `cargo nextest` |
| HTTP tests | ✓ | ✓ `tests.New(t)` | ✓ `#[laravel::test]` |
| Console tests | ✓ | ✓ | ✓ |
| Database tests | ✓ | ✓ numbered DB copy per package, rolled-back transaction | ✓ numbered DB copy per test, rolled-back transaction |
| Fakes, mocking | ✓ | ✓ 9 fake packages | ✓ `queue::fake`, `mail::fake`, ... |
| Browser tests (Dusk) | ✓ | ✗ | ✗ |

## AI and agents

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| AI SDK | ✓ | ✗ | In repo docs, feature `ai`; not in the site index |
| MCP, Boost, Converse, Agent Kit | ✓ | ✗ | ✗ |
| `AGENTS.md` + `.agents/skills/` in new apps | Via Boost | ✓ 8 skills | ✓ 9 skills |
| Docs bundled with the installed version | Via Boost | ✓ module `docs/` | ✓ crate `docs/` |

## Tooling and ops packages

| Component | PHP | Go | Rust |
| --- | --- | --- | --- |
| Code style | Pint | `gofmt` (CI) | `rustfmt`, `max_width = 120` |
| Dev environment | Sail, Homestead, Valet | `air` live reload | `nodemon` live reload |
| App server | Octane | `net/http` | `hyper` + `tokio` |
| Queue dashboard, metrics, debug UI | Horizon, Pulse, Telescope | ✗; OpenTelemetry tracing | ✗; OpenTelemetry tracing |
| Billing | Cashier (Stripe, Paddle) | ✗ | ✗ |
| Remote tasks | Envoy | ✗ | ✗ |
| Page router | Folio | ✗ | ✗ |
| Asset tool (legacy) | Mix | ✗ | ✗ |

## Cells with their own source

| Cell | Source |
| --- | --- |
| PHP migrations: "Rolling Back Migrations" | `https://laravel.com/php/docs/13.x/migrations.md:8` |
| PHP lazy loading: "Preventing Lazy Loading" | `https://laravel.com/php/docs/13.x/eloquent-relationships.md:38` |
| PHP input authorization: "Authorizing Form Requests" | `https://laravel.com/php/docs/13.x/validation.md:14` |
| PHP cookies live in the requests page ("Cookies") | `https://laravel.com/php/docs/13.x/requests.md:16` |
| PHP dates and Lottery live in helpers ("Dates and Time", "Lottery") | `https://laravel.com/php/docs/13.x/helpers.md:7,9` |
| Go has a `vite` page and Rust has none; Rust has `container`, `prelude` and `ai` pages and Go has none | `diff` of `GF:docs/documentation.md` and `RF:docs/documentation.md` links |
| Go and Rust dev reload: `air` v1.67.4 and `nodemon` 3.1.11 | `GA:package.json:6-7`; `RA:package.json` `dev:server`, `devDependencies` |
