# Go

Set up the linter, the analyzers and the templates in this order.

1. Copy the matching profile from `kits/go/profiles/` (`service.golangci.yml`, `library.golangci.yml` or `cli.golangci.yml`) to `.golangci.yml` beside `go.mod`.
   - In an existing repository, set `issues.new-from-rev: <40-char-commit-sha>` so only new lines fail while old debt is paid down.
   - Swap a `depguard` entry only for an infrastructure choice documented in `kits/go/STACK.md`.

2. Pin the Go analyzers and `deadcode` as Go tools at explicit versions:

   ```sh
   go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.6.0
   go get -tool golang.org/x/tools/cmd/deadcode@v0.54.0
   ```

   Run `go tool coding-kit ./...` (prefix `CODING_KIT_ROLE=cli` for a CLI module).

3. Copy `kits/go/templates/Makefile` to the module root (`make verify`, `make full`, `make fix`) and set `ROLE` and `INTEGRATION_TAGS`.

4. Copy the structural templates that apply:
   - `kits/go/templates/routes/`: a test knocks on every route, and fails for one that answers a caller with no session and isn't on the reviewed public list.
   - `kits/go/templates/architecture/architecture_test.go.tmpl`: holds package folders and which modules may import each other. Set `policy` to the folders the repository has.
   - `kits/go/templates/query/`: the type `query.SQL`, for a query whose text changes, such as a filter or a sort order. Copy both files as they are. The Makefile's `-sqltext.strict` refuses other text that wasn't written in the code; leave the flag out while an older project still builds its queries as text.
   - `kits/go/templates/redacted/`: the type `redacted.Secret[T]`, for each password, key and token in the settings. It prints, logs and marshals as `[redacted]`, and only `.Expose()` returns the value. Copy both files as they are.
