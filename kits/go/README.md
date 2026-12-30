# Go kit

Targets Go 1.27 (`go1.27.5`) and `golangci-lint` v2.16.0, and nothing older.

| Path | What it is |
| --- | --- |
| [LINTERS.md](LINTERS.md) | Every linter of `golangci-lint`, on or off, with the reason and its adoption in the atlas. Generated. |
| [STACK.md](STACK.md) | The stack: one pick per job, what it replaces, and why. Generated. |
| `profiles/` | One complete `golangci-lint` configuration per role: `service.golangci.yml`, `library.golangci.yml`, `cli.golangci.yml`. Generated. |
| `decisions.yaml` | The source of the linter decisions. |
| `picks.yaml` | The source of the stack. |
| `checks.yaml` | Every check inside the linters that have their own (`govet`, `staticcheck`, `gocritic`, `gosec`, `modernize`, `testifylint`, `revive`, `godoclint`), on or off with the reason. |
| `settings.yaml` | Linter settings shared by every profile. |
| `testdata/fixtures/` | A Go module the profiles are tested on: code that must be flagged, and code that must pass. |
| [analyzers/](analyzers/README.md) | Go analyzers (`go tool coding-kit`): standalone Go module with 44 `go/analysis` passes: 43 custom Go analyzers and 1 upstream `x/tools` pass (`scannererr`) not wired into `golangci-lint`. |
| [validate/](validate/README.md) | `validate`: Go module whose `Decode[T]` reads a JSON body with `encoding/json/v2`, requires every non-optional field and runs your own go-playground/validator, answering with JSON Pointer problems that never echo the input. XML, YAML, TOML and TOON get the same checks through the same `json` tags. |
| `templates/Makefile` | Copy-and-adapt parallel verification Makefile (`make verify`, `make full`, `make fix`). |
| `templates/service/` | Copy-and-adapt entrypoint of a service: timeouts, health routes, and a shutdown that finishes the running requests. |
| `templates/routes/` | Copy-and-adapt test that knocks on every route, and fails for one that answers a caller with no session and isn't on a reviewed public list. Beside it, helpers for what depends on your service: another customer's record, password guessing, account names, negative amounts and races. |
| `templates/query/` | Copy-and-adapt type for SQL whose text changes, such as a filter or a sort order. The compiler refuses a value in it. |
| `templates/redacted/` | Copy-and-adapt type for a password, a key or a token: `redacted.Secret[string]` prints, logs and marshals as `[redacted]`, and only `Expose()` returns the value. |
| `templates/architecture/` | Copy-and-adapt test that holds package folders, `doc.go`, and which modules may import each other. |
| [`templates/proto/buf.yaml`](templates/proto/buf.yaml) | Copy-and-adapt `buf` v2 config (`STANDARD` lint with `PROTOVALIDATE`, `FILE` breaking); with it at the root, `verify.ts` runs `buf format`, `buf lint` and `buf breaking` against the merge base, so a removed or renumbered field fails. Copy to `buf.yaml`. |

## What the profiles enforce

- **Every linter is on or off, with a reason.** A linter is on when its findings are bugs and nearly always right, and no other linter already reports them. Two written exceptions report no bug: holding code to the current form of the language (`modernize`, `staticcheck` simplifications and six quick fixes), and limiting function complexity (`gocognit`, at its default of 30).
- **The stack:** the standard library first (`errors`, `slices`, `log/slog`, `uuid`, `encoding/json/v2`, `net/http` routing), then one library per job (`pgx` with `sqlc`, `goose`, `connect`, `franz-go`, `valkey-go`, `testify` for assertions, `go.uber.org/mock` for mocks, `goleak` for goroutine leaks). Alternatives are banned via `depguard`, and the error message names the pick.
- **Choices:** where the pick depends on your infrastructure, swap the `depguard` rules in your copied `.golangci.yml` (for example, `go-redis` instead of `valkey-go`). See [STACK.md](STACK.md#choices).
- **Calls:** no `panic` outside `_test.go` files, no `os.Exit` outside `main`, no root context outside `main` and tests, no process-wide logger or HTTP client, no `time.Sleep` in tests.
- **Security:** `gosec` (SAST) in `golangci-lint`, `betterleaks` for secrets in `make verify`, and `govulncheck` (SCA) in `make full`.
- **Suppressions:** `nolintlint` requires every `//nolint` comment to name specific linters and explain why.
- **Errors nobody can act on:** `errcheck` is told which calls those are (`Close` on an `io.ReadCloser`, `Rollback` after `Commit`, writes to `http.ResponseWriter`), each with its reason in `settings.yaml`. Any other dropped error is written `_ = f()`, with a comment that says why it can go.
- **Go 1.27** in `go.mod`, with `exclude`, `godebug`, and `ignore` directives forbidden via `gomoddirectives`.

The roles differ in a few rules: a `cli` may print and use the local time zone; a `library`'s doc comments are checked with `godoclint`.

## Quick start

The Go kit uses native Go tooling with no wrapper CLI or extra manifest format.

1. **Copy a profile** to `.golangci.yml` next to your `go.mod`:
   - `profiles/service.golangci.yml` for long-running services and workers
   - `profiles/library.golangci.yml` for reusable packages
   - `profiles/cli.golangci.yml` for command-line tools

   Customize `.golangci.yml` directly for your module:
   - Set `run.build-tags` if you have tagged code (e.g. `integration`).
   - Set `issues.new-from-rev: <40-char-sha>` when adopting the kit in an existing codebase so only newly changed lines are reported while you clean up older code.
   - Swap `depguard` entries for any [STACK.md](STACK.md#choices) choice, or add project-specific `depguard` bans and narrow `linters.exclusions.rules` with a comment explaining why.

   Every profile sets `run.relative-path-mode: gomod`, so paths stay relative to `go.mod`.

2. **Install the Go analyzers, `deadcode` and `govulncheck` as Go tools** in `go.mod`:

   ```sh
   go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.6.0
   go get -tool golang.org/x/tools/cmd/deadcode@v0.54.0
   go get -tool golang.org/x/vuln/cmd/govulncheck@v1.11.0
   go mod tidy
   ```

   Run the analyzers directly with `go tool coding-kit ./...` (or `CODING_KIT_ROLE=cli go tool coding-kit ./...` for CLIs; see [kits/go/analyzers/README.md](analyzers/README.md)).

3. **Copy the parallel `Makefile`** from `templates/Makefile` to your module root and adapt `ROLE` or `INTEGRATION_TAGS`, and copy [`kits/repo/betterleaks.toml`](../repo/betterleaks.toml) beside it as `.betterleaks.toml`, which the secret scan reads. The scan reads commits, so the folder must be a Git repository:
   - `make verify` — fast offline checks in parallel after warming the Go cache (`golangci-lint`, the Go analyzers, build-tagged test compilation, `go test -race`, `go mod tidy -diff`, `betterleaks`, `actionlint`, `zizmor`).
   - `make full` — everything in `verify` plus `-shuffle=on`, 1x benchmarks, integration tests, `deadcode`, `go fix -diff`, `govulncheck`, and `hadolint`.
   - `make fix` — safe mechanical fixes (`golangci-lint run --fix`, `go fix ./...`, `go mod tidy`).
   - On your computer two targets run at a time, each on half the cores (`make full JOBS=4 GOMAXPROCS=4` picks your own). In CI they use the whole machine.
   - `make fuzz` — run each `Fuzz*` target for `FUZZ_TIME` (60s) to find new failing inputs; plain `go test` already replays the seeds and `testdata/fuzz/`.

4. **Copy structural templates** where they fit:
   - `templates/service/main.go.tmpl`: copy to `cmd/<name>/main.go` for a new service. It has every server timeout and a limit on every body, answers 503 on `/readyz` until each dependency that you list there answers, and finishes the running requests on SIGTERM.
   - `templates/routes/`: copy `routes.go`, `walk_test.go` and `routes_test.go` into your HTTP server package, and register every route through `Mux`. Rename the package in all three to yours, and import your package in `routes_test.go` in place of the kit's. No test can import `package main`: there, the two tests are `package main` too. In `routes_test.go`, build your handler, sign in, and list the public routes with a reason. The test sends each other route a request with no session (401) and a write from another site (403). It also checks body limits (413), shared caches, page headers and debug pages. Copy `abuse_test.go` too, and call its helpers with your own requests: one customer asks for another's record, or twenty requests at once spend the same coupon.
   - `templates/query/`: copy both files as they are, for a query whose text changes. The Makefile sets `-sqltext.strict`, so `make verify` asks of every query whether its text was written in the code ([strict](analyzers/docs/sqltext.md#strict-nothing-to-guess)). It needs `v0.4.0` of the analyzers. Leave it out while an older project still builds its queries as text.
   - `templates/redacted/`: copy both files as they are, and hold every secret of your settings in a `redacted.Secret`. A search for `.Expose()` then finds each place that one leaves by.
   - `templates/architecture/architecture_test.go.tmpl` — copy next to `go.mod` as `architecture_test.go`. With Go files beside it, name its package after theirs (`main_test` beside `package main`). Then set `policy`, whose folders are examples, and a pattern that matches no package fails: the `folders` that may hold a package, the `modules` that import each other only through an edge, the `roots` that may import them all, and the `edges`, each with its reason. Shared code imports no module. The TypeScript kit's [`checkArchitecture()`](../typescript/coding-kit/README.md#module-boundaries) holds the same policy.

5. **Install the pinned CLI tools** (`golangci-lint`, `betterleaks`, `actionlint`, `zizmor`, `hadolint`) using [kits/repo/tools/README.md](../repo/tools/README.md).

## Next.js Go routes

Next.js 16.5 compiles `route.go` and `proxy.go` (`experimental.goRoutes`) into one Go program. They are service code: lint them with `profiles/service.golangci.yml` and the Go analyzers. `TestNextGoRoutes` runs the profile over the docs' own examples in `testdata/nextjs/`.

- **Next's conventions report nothing:** `package route` in every route folder, upper-case `GET` and `POST`, `const MaxDuration`, `var Config = proxy.Config{...}` and `func Proxy`. The `replace nextjs.org/go => ./node_modules/next/go` line that `next dev` and `next build` write into `go.mod` is the one local replacement the profiles allow ([route.go setup](https://nextjs.org/docs/app/api-reference/file-conventions/route-go#setup)).
- **The kit's checks still apply** to the docs' examples: `encoding/json` (the pick is `encoding/json/v2`), an unchecked `json.NewEncoder(w).Encode`, `gosec` G705 (XSS) on a cookie or path value written into the response, G124 on a cookie without `Secure`, and the Go analyzers' `boundedio` on a `r.Body` read without `http.MaxBytesReader`.
- **`[slug]`, `[...slug]` and `(group)` folders are not import paths.** `go list ./...`, `go vet ./...`, `go mod tidy` and `golangci-lint run ./...` stop with `malformed import path "…/app/items/[slug]": invalid char '['` (`golangci-lint` exits 7 and lints nothing). Next compiles those folders from a virtual directory, so they build. Lint the other packages, then each such folder by its files:

  ```sh
  golangci-lint run $(go list -e -f '{{if not .Error}}{{.Dir}}{{end}}' ./...)
  find app -path '*[[(]*' -name '*.go' -exec dirname {} \; | sort -u |
    while read -r d; do golangci-lint run "$d"/*.go; done
  ```

- **`ParamValues` exists only in Next's build.** Next generates it in each route package, and "direct `go run` and `go test` do not inject" it, so a file that calls it fails type checking outside Next (`undefined: ParamValues`). `r.PathValue` type-checks everywhere.
- **Keep `route.go` thin.** Put the logic in `<module>/internal/...` packages, which the docs allow route folders to import: `./...` loads them, and `go test` runs their tests.

## Change the kit

1. Edit `decisions.yaml`, `checks.yaml`, `picks.yaml`, or `settings.yaml`.
2. Run `go run ./cmd/render` in `go`. It regenerates `profiles/`, `LINTERS.md`, `STACK.md`, and the generated part of `testdata/fixtures/`.
3. Add a line to `testdata/fixtures/flagged/` that the change must report, ending in `// want <linter>`, and code to `testdata/fixtures/clean/` that it must accept.
4. Run `go test ./...`. Run `KIT_ONLINE=1 go test ./...` after changing an import path in `picks.yaml`.

The tests prove that:

- every linter of the installed `golangci-lint` is decided, and the pinned Go and `golangci-lint` versions match what is installed;
- every check inside `govet`, `staticcheck`, `gocritic`, `gosec`, `modernize`, `testifylint`, `revive`, and `godoclint` is decided, and a profile runs the ones that are on and no other (for `modernize`, see Known limits);
- the generated files match their YAML sources;
- each profile reports exactly the lines the fixtures mark, and nothing in `testdata/fixtures/clean/`;
- every linter that is on reports at least once, apart from the few listed in `noFixture` with the reason;
- every pick is broken by a fixture, every banned path is reported, and every path a pick keeps is accepted;
- a defect that two checks know is reported by one linter (`testdata/fixtures/flagged/owners.go`);
- a source file with a mistake does not load: a path banned twice or under another banned path, two picks with one message, settings for a linter that is off;
- every project a pick cites bans the same thing in the atlas;
- a `go.mod` on an older Go release is rejected, and so is one with an `exclude`, `godebug`, or `ignore` directive;
- a choice and the pick it replaces each ban what the other keeps, and a profile rendered with that choice reports what it bans and accepts what it keeps;
- the kit's own code passes the repository's `.golangci.yml`;
- online (`KIT_ONLINE=1`): every path in `picks.yaml` is a module the Go module proxy knows, or a folder in the newest version of one.

## Import bans are exact

`depguard` matches a pattern as a string prefix: a ban on `github.com/pkg/errors` also bans `github.com/pkg/errorsx`, and a ban on `log` bans `log/slog`. The kit renders every banned path as two rules: the package itself (`path$`) and everything under it (`path/`). `testdata/fixtures/clean/imports.go` holds the paths that a prefix match would catch by accident.

`depguard` also tests an import against one rule only, the nearest before it in sorted order. With rules for both `a/b` and `a/b/c`, an import of `a/b/d` is tested against `a/b/c` and passes. A banned path under another banned path therefore does not load.

## One owner per finding

`staticcheck`, `govet`, `gocritic`, `gosec`, and `revive` know some of the same defects. The profiles were run over the test data of `golangci-lint`, `staticcheck`, `go-critic`, the `go vet` analyzers, and `revive`, and every pair of checks that reported the same line was compared. Where one check reported every line of the other for the same defect, the other is off (`checks.yaml` names each one and its owner). Where two checks overlap only in part, both stay on and `settings.yaml` lists the pairs.

Inside those linters every check is decided by name in `checks.yaml`, and a profile lists the checks that run: `gocritic`'s `enabled-tags`, `govet`'s `enable-all`, and `staticcheck`'s `all` would each bring in whatever the next release adds. A test asks the installed `golangci-lint` for the checks it has and fails when one is not decided.

## Known limits

- `modernize` takes only a list of the checks that do not run. A check a new release adds would run until the test above fails for it; for every other linter the profile lists what runs.
- The test reads the checks of `gosec`, `modernize`, and `testifylint` from the list `golangci-lint` validates a configuration against, which its authors keep by hand. A check they leave out of it is not seen.
- `golangci-lint` lints for the platform it runs on. A file for another platform (`//go:build windows`, `name_windows.go`, `!cgo`) is linted only by a run with that `GOOS`, `GOARCH`, or `CGO_ENABLED`.
- A call ban sees names, not arguments: `time.LoadLocation("Local")` passes the ban on the local zone. So does a method reached through an embedded type, such as `Local` on a struct that embeds `time.Time`.
- `musttag` reports a struct without tags even when the type marshals itself (`MarshalJSON`, `MarshalJSONTo`, `MarshalText`, `MarshalYAML`). For configured functions (`encoding/json/v2`, `go.yaml.in/yaml/v4`), `golangci-lint` has no setting to say which interfaces excuse a type; add the tags.
- `gocheckcompilerdirectives` v1.4.0 reports an unknown `//go:` directive only when something follows it: `//go:noinlin` alone passes.
- `errcheck` reports `defer f.Close()` on a file that was only read: it cannot tell that file from one that was written, where the error means lost data. Write `defer func() { _ = f.Close() }()`, which passes. A `//nolint:errcheck` beside it has nothing left to silence, and `nolintlint` reports it.
- `musttag` does not know `sigs.k8s.io/yaml`, the choice for types with JSON tags.
- `rowserrcheck` reports rows from `pgx` only in a package that imports `github.com/jackc/pgx/v5` itself. A package that reaches `pgx` through `pgxpool` alone is not checked.
- `a != b` on two `time.Time` values is not reported by `golangci-lint` alone (`staticcheck QF1009` knows `==` only, and `revive`'s `time-equal` is off for flaky type loading). The [Go analyzers](analyzers/README.md)' `timeequal` reports it.
- `musttag` v0.14.0 stops the whole run with an error on `json.Unmarshal(f())`, where `f` returns both arguments. Pass the two values as two arguments.

## Moving to a new `golangci-lint` or Go

Change the version in `decisions.yaml` and in `kits/repo/tools/tools.tsv`, then run `go test ./...` in `go`. The tests fail on every linter that is new or gone until it is decided, and on every check inside a linter that is new or gone.

## OWASP Top 10:2025 coverage

<!-- BEGIN GENERATED OWASP COVERAGE -->
Generated by `node invariants/attacks/coverage.ts --write` from [`invariants/attacks/manifest.json`](../../invariants/attacks/manifest.json) (47 of 57 attack samples statically caught; 7 held by copyable runtime test templates). See [full attack proof coverage](../../invariants/attacks/COVERAGE.md).

| OWASP Top 10:2025 | Coverage | Rules & test templates | Uncovered |
| --- | ---: | --- | --- |
| A01 Broken Access Control | 10 of 13 (+3 test) | `G305`, `G703`, `G704`, `G710`, `massassign`, `origincheck`, `returnAfterHttpError`, `sharedcache`, `websocketorigin`, [`abuse_test.go`](templates/routes/abuse_test.go) (test), [`walk_test.go`](templates/routes/walk_test.go) (test) | — |
| A02 Security Misconfiguration | 3 of 5 (+1 test) | `G124`, `G402`, `origincheck`, [`walk_test.go`](templates/routes/walk_test.go) (test) | `debug-route` (nothing yet) |
| A03 Software Supply Chain Failures | supply chain | `govulncheck`, `go.sum`, `gomoddirectives`, `osv-scanner` | — |
| A04 Cryptographic Failures | 6 of 6 | `G401`, `G404`, `G407`, `G501`, `passwordhash`, `plainhttp`, `secretequal` | — |
| A05 Injection | 17 of 18 | `G103`, `G203`, `G204`, `G702`, `G705`, `G708`, `hostlink`, `requestcode`, `sharedcache`, `sqltext` | `prompt-injection` (nothing yet) |
| A06 Insecure Design | 1 of 2 (+1 test) | `stalewrite`, [`abuse_test.go`](templates/routes/abuse_test.go) (test) | — |
| A07 Authentication Failures | 3 of 6 (+2 test) | `Betterleaks`, `tokencheck`, [`abuse_test.go`](templates/routes/abuse_test.go) (test) | `secret-fallback` (nothing yet) |
| A08 Software or Data Integrity Failures | 2 of 2 | `droppedcheck`, `requestcode` | — |
| A09 Security Logging and Alerting Failures | 2 of 2 | `G706`, `slogsafe` | — |
| A10 Mishandling of Exceptional Conditions | 3 of 3 | `boundedio`, `failopen`, `httperrortext` | — |
<!-- END GENERATED OWASP COVERAGE -->
