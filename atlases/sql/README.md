# SQL atlas

How public projects lint, check and test SQL migrations and queries: the tools and their rules, what 28 public repos run and turn off, the checks that recur, what practitioners say, the outages migrations caused, and the decisions the SQL kit needs. PostgreSQL first; MySQL and SQLite where a source covers them.

## Snapshot

- Date: 2026-12-15, for release tags, repository commits, star counts, code search totals and fetched pages.
- Reference versions:
  - squawk v2.75.0 (the kit's pin);
  - sqlfluff 4.6.0 and sqruff v0.44.0;
  - Postgres Language Server 0.28.2, eugene 0.8.5, pgspot 0.9.4 and splinter 2026.11.0;
  - Atlas v1.4.0, pgTAP v1.3.4 and sqlc v1.31.1 (the kit's pin at the snapshot);
  - drizzle-kit 1.0.0-rc.6;
  - strong_migrations v3.0.0, django-migration-linter v7.0.0 and skeema v1.14.2;
  - PostgreSQL 19 manual; PostgreSQL 18.7 and 19.0 in [postgres-18-19.md](postgres-18-19.md).

## Numbers

| Count | What was counted |
| ---: | --- |
| 78 | squawk rules at v2.75.0: 51 on by default, 27 opt-in. The kit turns on 19 of the 27. |
| 81 | sqlfluff rules at 4.6.0; 29 in `core`; 6 that catch a likely wrong result. |
| 63 | Postgres Language Server file rules, plus 23 database rules. [tools.md](tools.md#postgres-language-server) names 13 that squawk v2.75.0 lacks. |
| 14 | Tools described with rules, license, offline use and false-positive record in [tools.md](tools.md); 16 more listed with version and license. |
| 28 | Public repos surveyed at a pinned commit in [repos.md](repos.md). |
| 17 | Of those, repos that lint migrations for lock safety: squawk 7, strong_migrations 4, own code or cops 4 (GitLab, Sentry, PostHog, Sim), Atlas 1, django-migration-linter 1. |
| 4 of 5 | squawk configs that turn off a timeout rule. |
| 4 | Repos that check or test down migrations. |
| 0 | Repos that assert their runtime database role's privileges or the session time zone in CI. |
| 8 | Public incidents from owners' postmortems in [incidents.md](incidents.md); 5 were migrations that ran as written, 1 an `int` key that ran out, 1 a migration command run against production, 1 a grant change. |
| 10 | Decisions for the owner in [open-questions.md](open-questions.md). |

## Files

| File | Contents |
| --- | --- |
| [tools.md](tools.md) | squawk (every rule), sqlfluff (every rule), sqruff, Postgres Language Server, eugene, Atlas, pgTAP, `sqlc vet`, `drizzle-kit check`, strong_migrations, django-migration-linter, splinter, pgspot, skeema; then runners and schema-change tools with version and license. |
| [repos.md](repos.md) | 28 repos: stack, linter, history check, down test, database test, drift check, with file and line links at a pinned SHA; code search totals; squawk exclusions tallied. |
| [recurring-checks.md](recurring-checks.md) | 12 checks: lock-safe DDL, timeouts, expand and contract, order and immutability, down migrations, drift, timestamptz and UTC, RLS and roles, query plans, N+1, transaction scope, query style. With the reasons repos give for turning squawk rules off. |
| [practitioners.md](practitioners.md) | The PostgreSQL docs and wiki, GitLab, Sentry, GoCardless, PayPal, Xata, postgres.ai, Atlas, squawk, strong_migrations, Supabase, Rails, Prisma, PlanetScale, MySQL and SQLite docs. |
| [incidents.md](incidents.md) | GitHub (2012, 2021, 2026), Basecamp, GoCardless, Linear, Resend, Cloudflare: what broke, impact, the fix the owner named. |
| [postgres-18-19.md](postgres-18-19.md) | What PostgreSQL 18 and 19 change for schema, migrations and queries; squawk, Drizzle and sqlc support; managed-service availability; a minimum-version recommendation requested by the owner. |
| [open-questions.md](open-questions.md) | The migration runner first, then timeouts, down migrations, ORM types, a second linter, UTC and role tests, database-backed checks, query linting, MySQL and SQLite, concurrent runs. |

## What the kit runs today

The [SQL kit](../../kits/sql/README.md) documents the decided `squawk` rules, migration immutability checks ([check-migrations.sh](../../kits/sql/scripts/check-migrations.sh)), `sqlc vet`, and PostgreSQL invariant templates.

## Method

- Tools: release metadata from the GitHub REST API; rule lists read from source or docs at the release tag, cloned shallow. Line links point to that tag.
- Repos: candidates from GitHub code search (queries and totals in [repos.md](repos.md#code-search-totals)), then the files read through the GitHub API at the default-branch head. Nothing was built or run.
- False-positive records: GitHub issue search for "false positive" in the title, per tool repository.
- Pages were fetched as text on 2026-12-15 with a headless text browser; quotes were matched against the fetched copy.
- Authors are named by organization, not by person.

## Coverage limits

- No tool was run. Offline behaviour and network use come from source and docs.
- Code search counts files, caps results and ranks by relevance; the sample favours large, active projects.
- A check called from a script outside the files read, or from CI outside the repository, is not seen. GitLab's checks come from its docs and its cop directory, not a CI run.
- The django-migration-linter false-positive count could not be searched: the repository moved and the search API refused the query.
- PayPal's post and Xata's post show no date on the fetched page.
- One GitHub incident (a migration that removed indexes still named in an index hint) was found only in search snippets; see [incidents.md](incidents.md#not-verified).
- N+1 detection was not measured across the surveyed repos.
- Company-internal migration rules are not public; configuration evidence comes from open-source repos.
