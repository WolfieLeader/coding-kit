# Go kit analyzers (`go tool coding-kit`)

Custom `go/analysis` passes and one upstream `golang.org/x/tools` pass, `scannererr`, that `golangci-lint` doesn't have yet. They ship as a standalone Go module (`github.com/WolfieLeader/coding-kit/kits/go/analyzers`), released by `kits/go/analyzers/vX.Y.Z` tags with notes in [`CHANGELOG.md`](CHANGELOG.md).

## Install

```sh
# Pinned in the project's go.mod as a tool (run via `go tool coding-kit ./...`)
go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.6.0

# Or a standalone binary on PATH
go install github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.6.0
```

Run directly on any module:

```sh
go tool coding-kit ./...
# or
coding-kit ./...
```

Each report ends with the name of its analyzer, such as `(sqltext)`: open the page `docs/<name>.md`, or disable that analyzer when investigating:

```sh
coding-kit -slogsafe=false ./...
```

Hold every query to a text that was written in the code ([strict](docs/sqltext.md#strict-nothing-to-guess)):

```sh
coding-kit -sqltext.strict ./...
```

Behind a transaction pooler such as PgBouncer, hold a connection of your own to the rules of the pool too ([strict](docs/pooledsession.md#strict-behind-a-transaction-pooler)):

```sh
coding-kit -pooledsession.strict ./...
```

Set `CODING_KIT_ROLE` (`service`, `library`, or `cli`) when a role skips an analyzer on purpose; with `cli`, `httperrortext` is off and `shutdown` leaves out its signal check:

```sh
CODING_KIT_ROLE=cli coding-kit ./...
```

### It keeps what it found

A run reads only the packages that changed, and those that import them. It keeps the rest in `coding-kit` inside Go's own cache (`go env GOCACHE`), so a CI that restores Go's cache restores this one too. On a repository of 4,900 files:

| Run | CPU seconds | In 0.6.0 |
| --- | --- | --- |
| Nothing changed | 7 | 140 |
| One file of a command changed | 12 | 140 |
| One file changed that most packages import | 65 | 140 |
| The first run | 167 | 140 |

- **The first run can cost more:** on a small project with many dependencies, about three times as much. So let a CI keep `GOCACHE`; `actions/setup-go` does.
- **In a CI that keeps no cache,** run `coding-kit -test ./...`. It reads everything from source in one process, as 0.6.0 did, and reports the same: 16 CPU seconds and not 44 on a project of 496 files.
- **What makes it read a package again:** a change in the content of any of its files, its imports, their types, the module or Go version, the flags, `CODING_KIT_ROLE`, or `coding-kit` itself.
- **Code that doesn't compile** is read from source, all of it, as before. So is every run with a flag that isn't one of an analyzer, such as `-fix`, or with a `GOPACKAGESDRIVER`, such as Bazel's.
- **To start again**, delete that folder. What no run used for five days goes by itself. `go clean -cache` leaves it.

## Included analyzers (44)

Each name opens its page: why the analyzer is there, a bad example, a good one, and exactly what it reports. The tests run each example.

| Analyzer | [Severity](../../README.md#severity) | Source | In one line |
| --- | --- | --- | --- |
| [`scannererr`](docs/scannererr.md) | 🟡 Medium | `golang.org/x/tools` | Ask a `bufio.Scanner` for its error after the loop. |
| [`boundedio`](docs/boundedio.md) | 🟠 High | custom | Read a request's body and unpacked data only up to a limit. |
| [`connectvalidate`](docs/connectvalidate.md) | 🟠 High | custom | Check requests on a Connect server. |
| [`connstream`](docs/connstream.md) | 🟠 High | custom | Read a raw connection only up to a limit. |
| [`droppedcheck`](docs/droppedcheck.md) | 🟠 High | custom | Use the answer of every check. |
| [`failopen`](docs/failopen.md) | 🟠 High | custom | Refuse when the check itself fails. |
| [`franzgo`](docs/franzgo.md) | 🟠 High | custom | Handle Kafka errors, and commit after the work is done. |
| [`ginabort`](docs/ginabort.md) | 🟠 High | custom | Stop a Gin request in the middleware that refuses it. |
| [`gooselock`](docs/gooselock.md) | 🟡 Medium | custom | Take a lock before you run migrations. |
| [`hostlink`](docs/hostlink.md) | 🟠 High | custom | Take the address of your site from the config, not from the request. |
| [`httpclienttimeout`](docs/httpclienttimeout.md) | 🟠 High | custom | Give every `http.Client` a time limit. |
| [`httperrortext`](docs/httperrortext.md) | 🟡 Medium | custom | Log a server error, and don't send its text. |
| [`invisiblechar`](docs/invisiblechar.md) | 🟠 High | custom | Refuses characters that you can't see in the source. |
| [`jsonduration`](docs/jsonduration.md) | 🟡 Medium | custom | Say how `encoding/json/v2` writes a `time.Duration`. |
| [`jsonv2omitempty`](docs/jsonv2omitempty.md) | 🟡 Medium | custom | Use `omitzero` to leave out a zero in `encoding/json/v2`. |
| [`mainrootctx`](docs/mainrootctx.md) | ⚪ Low | custom | Make the root context in `main()` and pass it on. |
| [`massassign`](docs/massassign.md) | 🟠 High | custom | Decode a request into a type with only the fields that the caller may choose. |
| [`origincheck`](docs/origincheck.md) | 🟠 High | custom | Compare the whole origin, and answer only the sites that you know. |
| [`osroot`](docs/osroot.md) | 🟠 High | custom | Open a file that a request names through an `os.Root`. |
| [`passwordhash`](docs/passwordhash.md) | 🟠 High | custom | Hash a password with a slow hash: Argon2id or bcrypt. |
| [`pgxrowsaffected`](docs/pgxrowsaffected.md) | 🟡 Medium | custom | Check that an `UPDATE` of one row found it. |
| [`plainhttp`](docs/plainhttp.md) | 🟠 High | custom | Call other machines over `https://` and `wss://`. |
| [`pooledsession`](docs/pooledsession.md) | 🟠 High | custom | Leave no setting, lock, temporary table or `LISTEN` behind on a connection of the pool. |
| [`protojson`](docs/protojson.md) | 🟡 Medium | custom | Write protobuf messages as JSON with `protojson`. |
| [`queryloop`](docs/queryloop.md) | 🟡 Medium | custom | Send one query for all the keys, not one for each. |
| [`regexloop`](docs/regexloop.md) | 🟡 Medium | custom | Compile a pattern once, before the loop. |
| [`requestcode`](docs/requestcode.md) | 🔴 Critical | custom | Don't run or load what a request sends. |
| [`secretanswer`](docs/secretanswer.md) | 🟠 High | custom | Keep passwords, their hashes and bare tokens out of an answer. |
| [`secretequal`](docs/secretequal.md) | 🟠 High | custom | Compare a secret in constant time. |
| [`sharedcache`](docs/sharedcache.md) | 🟠 High | custom | Don't let a shared cache keep an answer that was made for one visitor. |
| [`shutdown`](docs/shutdown.md) | 🟡 Medium | custom | Stop a server cleanly on `SIGTERM`, within a time limit. |
| [`slogsafe`](docs/slogsafe.md) | 🟠 High | custom | Log the fields you need, not whole URLs, headers and structs. |
| [`sqltext`](docs/sqltext.md) | 🔴 Critical | custom | Build a query from your own constants, and send every value as a parameter. |
| [`stalewrite`](docs/stalewrite.md) | 🟠 High | custom | Let the database count. Don't write a number that you read before. |
| [`telemetrykeys`](docs/telemetrykeys.md) | 🟡 Medium | custom | Keep personal data out of traces, and IDs out of metric labels. |
| [`testclock`](docs/testclock.md) | ⚪ Low | custom | Don't let a unit test wait for real time. |
| [`timeequal`](docs/timeequal.md) | 🟡 Medium | custom | Compare two times with `Equal`. |
| [`tokencheck`](docs/tokencheck.md) | 🔴 Critical | custom | Check a token before you believe it, and give it an end when you sign it. |
| [`txscope`](docs/txscope.md) | 🟠 High | custom | Inside a transaction, use `tx` and not the pool. |
| [`unfailabletest`](docs/unfailabletest.md) | 🟡 Medium | custom | Write a test that can fail. |
| [`unreadcase`](docs/unreadcase.md) | 🟡 Medium | custom | Read each field that a test's cases set. |
| [`validatetag`](docs/validatetag.md) | 🟡 Medium | custom | Catches `validate` tags that panic or check nothing. |
| [`websocketorigin`](docs/websocketorigin.md) | 🟠 High | custom | Say which sites may open a WebSocket. |
| [`wirealloc`](docs/wirealloc.md) | 🟠 High | custom | Check a length from the network before you allocate it. |

Every custom analyzer skips generated files (`ast.IsGenerated`).

## Tried and left out

Each was built or checked and then left out, because an agent that applies its message literally would make code worse, or because it needs a pick the kit does not have yet. The false-positive counts come from running the analyzers on caddy, pgx, go-task, redpanda-data/connect, redpanda-data/console and connect-go (and the OpenTelemetry demo's Go services) on 2026-12-15.

| Check | Why it is out |
| --- | --- |
| `Deprecated:` declarations and `V2`/`Legacy`/`Old` twins in a service or cli ("no second way") | 7 findings, 2 right. The rest marked user-facing compatibility that outlives code callers: config fields of a deprecated component, a template function users call in their Taskfiles, and enum values for stored data formats. Deleting them breaks users. |
| A test that runs code and asserts nothing | 6 findings, 1 right. The rest checked on purpose that code does not panic or race (`go test -race`), so an added assertion is noise. `unfailabletest` keeps the one case that was right: a test that runs no code. |
| A secret type revealed into a log or an error | Not built yet. The kit had no secret type to match until [`templates/redacted`](../templates/redacted), whose `Expose` is the call to look for. |
| A credential in a URL | The right fix depends on the other side: a partner API that takes only a query key, a presigned URL, a link in an e-mail that carries a token, a database DSN with `password=` in its query. The one hit in the projects above was a DSN. |
| The client IP read outside one helper | The kit has no client-IP helper, and which proxy hops to trust is deployment config the code does not show. The projects above read no forwarding header outside such code. |
| Money: a float in a money type, map-order leftovers | Needs a money pick first. |
