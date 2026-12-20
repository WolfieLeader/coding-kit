# Laravel PHP: the batteries

Every first-party component in the Laravel 13.x docs navigation, one line each.
Read on 2026-12-20 from the Markdown docs index, `https://laravel.com/php/docs.md`.

- **Source for each row:** the page in its **Doc** column, at `https://laravel.com/php/docs/13.x/<page>.md`.
  The line paraphrases the page's introduction unless it is in quotes.
- **Order:** the order of the docs index, grouped by its own section names.

## Version

| Fact | Source |
| --- | --- |
| The docs index is titled "Laravel Documentation (13.x)" | `/php/docs.md:7` |
| Laravel 13: released March 17th, 2026; PHP 8.3 - 8.6; bug fixes until Q3 2027; security fixes until March 17th, 2028 | `releases.md:31` |
| "Major framework releases are released every year (~Q1), while minor and patch releases may be released as often as every week." | `releases.md:10` |
| "For all Laravel releases, bug fixes are provided for 18 months and security fixes are provided for 2 years." | `releases.md:22` |
| "Laravel 13.x requires a minimum PHP version of 8.3." | `releases.md:63` |
| Latest `laravel/framework` release: `v13.48.0`, 2026-12-16 | `gh api repos/laravel/framework/releases` |
| `laravel/framework`: 35,427 stars, MIT, created 2013-01-10 | `gh api repos/laravel/framework`, 2026-12-20 |

## Getting started and architecture

| Component | What it does | Doc |
| --- | --- | --- |
| Configuration | Config files in `config/`, each option documented | `configuration` |
| AI Assisted Development | Framework guidance for coding agents | `ai` |
| Directory Structure | Default app layout; "Laravel imposes almost no restrictions on where any given class is located" | `structure` |
| Frontend | Backend features plus a choice of frontend stack | `frontend` |
| Starter Kits | App scaffolds with routes, controllers and views; React, Svelte, Vue, Livewire | `starter-kits` |
| Deployment | Production checklist | `deployment` |
| Request Lifecycle | How a request flows through the framework | `lifecycle` |
| Service Container | Dependency injection: dependencies "injected" through the constructor or setters | `container` |
| Service Providers | "the central place of all Laravel application bootstrapping" | `providers` |
| Facades | A "static" interface to classes in the service container | `facades` |

## The basics

| Component | What it does | Doc |
| --- | --- | --- |
| Routing | Routes from a URI and a closure or controller; groups, model binding, rate limits, CORS, route cache | `routing` |
| Middleware | Inspect and filter HTTP requests, such as an auth check | `middleware` |
| CSRF Protection | Guards against cross-site request forgery | `csrf` |
| Controllers | Classes that group request-handling logic | `controllers` |
| HTTP Requests | `Illuminate\Http\Request`: input, cookies, files | `requests` |
| HTTP Responses | Strings, arrays, views, redirects, downloads, streams | `responses` |
| Views | HTML kept in separate files | `views` |
| Blade Templates | Template engine; templates compile to plain PHP and are cached | `blade` |
| Asset Bundling (Vite) | Official Vite plugin and Blade directive | `vite` |
| URL Generation | Helpers for links and redirects | `urls` |
| HTTP Session | Per-user state across requests, in a store | `session` |
| Validation | Several approaches; most common is `validate` on the request | `validation` |
| Error Handling | Report and render exceptions via `withExceptions` in `bootstrap/app.php` | `errors` |
| Logging | Log to files, the system error log, and Slack | `logging` |

## Digging deeper

| Component | What it does | Doc |
| --- | --- | --- |
| Artisan Console | The `artisan` CLI and custom commands | `artisan` |
| Broadcasting | Server events to the browser over WebSockets | `broadcasting` |
| Cache | Store slow results for fast reads | `cache` |
| Collections | `Illuminate\Support\Collection`: fluent array wrapper | `collections` |
| Concurrency | `Concurrency` facade runs independent slow tasks at once | `concurrency` |
| Context | Capture and share data across requests, jobs and commands; included in logs | `context` |
| Contracts | Interfaces for core services, such as `Illuminate\Contracts\Queue\Queue` | `contracts` |
| Events | Observer pattern: events in `app/Events`, listeners in `app/Listeners` | `events` |
| File Storage | Filesystem abstraction on Flysystem: local, SFTP, S3 | `filesystem` |
| Helpers | Global PHP helper functions | `helpers` |
| HTTP Client | Wrapper around the Guzzle HTTP client | `http-client` |
| Image Manipulation | Resize, crop, encode, store images; powered by Intervention Image | `images` |
| Localization | Strings in several languages | `localization` |
| Mail | Email API on Symfony Mailer; SMTP and other drivers | `mail` |
| Notifications | Email, SMS (Vonage) and Slack delivery channels | `notifications` |
| Package Development | How packages add features to Laravel | `packages` |
| Processes | API around the Symfony Process component | `processes` |
| Queues | Background jobs outside the web request | `queues` |
| Rate Limiting | Limit any action in a time window, on the cache | `rate-limiting` |
| Search | Built-in full-text and semantic search; external engines optional | `search` |
| Strings | String helper functions | `strings` |
| Task Scheduling | The schedule defined in code, not in cron entries | `scheduling` |

## Security

| Component | What it does | Doc |
| --- | --- | --- |
| Authentication | Login tools: guards and providers | `authentication` |
| Authorization | Gates and policies for user actions | `authorization` |
| Email Verification | Send and verify email-verification links | `verification` |
| Encryption | AES-256 / AES-128 via OpenSSL; every value signed with a MAC | `encryption` |
| Hashing | `Hash` facade: Bcrypt and Argon2 | `hashing` |
| Resetting Passwords | Send reset links and reset passwords | `passwords` |

## Database and Eloquent

| Component | What it does | Doc |
| --- | --- | --- |
| Database: Getting Started | Raw SQL, query builder, Eloquent; "first-party support for five databases": MariaDB 10.3+, MySQL 5.7+, PostgreSQL 10.0+, SQLite 3.26.0+, SQL Server 2017+ | `database` (lines 20-27) |
| Query Builder | Fluent interface for most database operations | `queries` |
| Pagination | Paginator built into the query builder and Eloquent | `pagination` |
| Migrations | "like version control for your database" | `migrations` |
| Seeding | Seed classes in `database/seeders` | `seeding` |
| Redis | PhpRedis extension or Predis | `redis` |
| MongoDB | Document database support | `mongodb` |
| Eloquent: Getting Started | The ORM: one model per table | `eloquent` |
| Eloquent: Relationships | Related tables: one-to-many and other kinds | `eloquent-relationships` |
| Eloquent: Collections | Collection class returned by multi-row queries | `eloquent-collections` |
| Eloquent: Mutators & Casting | Transform attribute values on read and write | `eloquent-mutators` |
| Eloquent: API Resources | Transformation layer from models to JSON | `eloquent-resources` |
| Eloquent: Serialization | Models and relationships to arrays or JSON | `eloquent-serialization` |
| Eloquent: Factories | Default attributes for test and seed records | `eloquent-factories` |

## AI

| Component | What it does | Doc |
| --- | --- | --- |
| AI: Getting Started | Overview of the first-party AI packages | `ai-getting-started` |
| Laravel AI SDK | One API for OpenAI, Anthropic, Gemini and more: agents, tools, structured output | `ai-sdk` |
| Laravel Converse | Chat bots across Slack, Telegram, GitHub, Microsoft Teams and web pages | `converse` |
| Laravel MCP | Lets AI clients use the app through the Model Context Protocol | `mcp` |
| Laravel Boost | Guidelines, agent skills and an MCP server for coding agents | `boost` |
| Agent Kit | Starter kit for AI agents in Slack, Telegram, GitHub and Microsoft Teams | `agent-kit` |

## Testing

| Component | What it does | Doc |
| --- | --- | --- |
| Testing: Getting Started | Pest and PHPUnit set up out of the box | `testing` |
| HTTP Tests | Fluent API to send requests and check responses | `http-tests` |
| Console Tests | Test custom Artisan commands | `console-tests` |
| Laravel Dusk | Browser automation and testing; standalone ChromeDriver | `dusk` |
| Database Testing | Assertions, factories, seeders | `database-testing` |
| Mocking | Mock events, jobs and other parts in tests | `mocking` |

## First-party packages

| Package | What it does | Doc |
| --- | --- | --- |
| Cashier (Stripe) | Stripe subscription billing | `billing` |
| Cashier (Paddle) | Paddle Billing subscriptions | `cashier-paddle` |
| Envoy | Run tasks on remote servers, Blade-style syntax | `envoy` |
| Fortify | Frontend-agnostic auth backend: login, registration, reset, verification, two-factor | `fortify` |
| Folio | Page-based router: a Blade file becomes a route | `folio` |
| Head | `<head>` metadata: title, Open Graph, canonical, robots, structured data | `head` |
| Homestead | Pre-packaged Vagrant box | `homestead` |
| Horizon | Dashboard and code-driven config for Redis queues | `horizon` |
| Mix | webpack build steps (older asset tool) | `mix` |
| Octane | Serve the app on FrankenPHP, Open Swoole, Swoole or RoadRunner | `octane` |
| Passport | OAuth2 server | `passport` |
| Pennant | Feature flags | `pennant` |
| Pint | Opinionated code style fixer on PHP CS Fixer | `pint` |
| Precognition | Run a future request's validation early: live frontend validation | `precognition` |
| Prompts | Forms for command-line apps | `prompts` |
| Pulse | Performance and usage dashboard: slow jobs, endpoints, active users | `pulse` |
| Reverb | First-party WebSocket server for broadcasting | `reverb` |
| Sail | CLI for the default Docker (`compose.yaml`) dev environment | `sail` |
| Sanctum | Auth for SPAs, mobile apps and token APIs | `sanctum` |
| Scout | Model search; built-in `database` engine, external engines optional | `scout` |
| Socialite | OAuth login: Facebook, X, LinkedIn, Google, GitHub, GitLab, Bitbucket, Slack | `socialite` |
| Telescope | Local debug insight: requests, exceptions, logs, queries, jobs | `telescope` |
| Valet | macOS dev environment on Nginx and DnsMasq | `valet` |

## Counts

| Count | Value | How |
| --- | --- | --- |
| Pages in the 13.x docs index | 105 | `grep -c '^- \['` on `/php/docs.md` |
| Rows above | 101 | Index pages minus Release Notes, Upgrade Guide, Contribution Guide and Installation |
