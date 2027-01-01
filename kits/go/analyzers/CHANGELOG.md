# Changelog

All notable changes to the Go analyzers module (`github.com/WolfieLeader/coding-kit/kits/go/analyzers`) are documented in this file. A tag `kits/go/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

**Fewer false reports on code that no rule was written for, and a ~20× faster second run.** Four public projects that the rules had never seen showed most of the false reports.

### Changed
- **A second run takes about a twentieth of the time.** `coding-kit` keeps what it found of each package in Go's cache, and reads a package again only when something that it read has changed. Over the eight public repositories of the corpus, a run goes from 579 to 32 CPU seconds, with the same reports byte for byte, and the largest needs 0.2 GB instead of 9. A first run costs about the same in total, and up to three times as much on a small project with many dependencies: in a CI that keeps no cache, `coding-kit -test ./...` still reads everything from source in one process. The [README](https://github.com/WolfieLeader/coding-kit/blob/main/kits/go/analyzers/README.md#it-keeps-what-it-found) says what makes it read again.
- **`secretequal`** and **`slogsafe`** read a name the same way: it has to end in the secret, and after it may come only its form (`tokenBytes`, `secretVal`, `secretCurrent`) or where it is from (`tokenFromEnv`). They now also report `signingKey`, `encryptionKey`, `authorization`, `bearer`, `jwt`, `cookie`, `cardNumber`, `ssn`, `hashedPin`, and codes such as `mfaCode`, `backupCode` and `userPin`. `secretequal` also reports a `stopToken`, the link in a mail that ends the mails. They no longer report `maskedToken`, `encryptedPassword`, `tokenExpiry`, `secretVersion` or `passwordPolicy`.
- **`boundedio`** reads Echo: `c.Request().Body`, `c.FormFile` and `c.MultipartForm()` are reported without a limit. `middleware.BodyLimit` counts for the routes it is registered with.
- **`boundedio`** takes a limit only from the handler itself, from a middleware that wraps it, or from the place that registers it. Before, one middleware that nobody used could quiet the whole package. These are reported again, so set the limit in them too:
  - a helper such as `read(r)`, also when each of its callers sets a limit;
  - a handler in a map or behind an interface, and one that no place in the package registers;
  - an exported handler outside `package main`, because another package can register it without the limit;
  - a handler of a router that also listens by itself, with `e.Start(":8080")` or `r.Run()`;
  - a handler whose router gets its limit in another function or package, such as in the callback of chi's `Route`.
- **Each analyzer that leaves tests out** also leaves out a file that starts an `httptest.NewServer` and has `test`, `mock`, `fake`, `stub` or `fixture` as a word of its path, such as a stand-in server in `api_mock.go` or `testserver/`. A `main.go` that starts one still counts as code that ships, and so does `attest/login.go`.

### Fixed
- **`sqltext`** reported a value that a helper of your own had looked for with `==` in your list, such as `listContains(order, fields)`, what a method of a `…Config` gives when nothing shows that it is the request's, and what `ReplaceAllString` left when the pattern takes away all but digits, or between quotes each quote.
- **`secretequal`** reported `store.SetNX(key, token) != token` for a token that the function had just made up, and read the `auth` of `c.AuthToken` as the name of a caller.

## 0.6.0

**Two new analyzers, and two that see more,** so a project that passed 0.5.0 can get new reports.

### Added
- **`queryloop`** reports a query that a loop sends for each item of a list, or for each row of another query. Send all the keys in one, or queue them in a `pgx.Batch`. SQLite, a list of three, a chunk of the keys and a statement that is tried again until it works pass.
- **`osroot`** reports a file that a request names, opened with `os.Open` and the like, `os.OpenRoot`, `os.DirFS` or `http.ServeFile`. Open the folder with `os.OpenRoot`: what comes out of that can't leave it. It also follows a name out of a decoded body. `os.RemoveAll` is reported too where the name can be the folder itself, such as `a/..`: check that the joined path starts with the folder and a slash.

### Changed
- **`txscope`** reads an explicit `pool.Begin(ctx)` up to its `Commit` or `Rollback`, and reports a helper such as `r.debit(ctx)` that runs its query on `r.pool`. A handle that is made again from the transaction (`stmt, err = tx.Prepare(…)`) passes.
- **`secretequal`** knows an HMAC that a function of the package returns, and what `Expose()` returns of the kit's `redacted.Secret`. It follows both through more variables, and an HMAC through conversions, encodings, `strings.ToUpper`, `strings.ToLower` and `fmt.Sprintf`, one in another.
- **`regexloop`** reads a function that is called where it stands, `func() { … }()`, as part of the loop, and reports `if cache[id] == nil { cache[id] = regexp.MustCompile("^a$") }`, which compiles the pattern for each key.
- **`sqltext`** reads a function that quotes or escapes a value, when the package has it. `strings.ReplaceAll(x, "'", "''")` is safe between single quotes and nowhere else, and `html.EscapeString` and `url.QueryEscape` don't make a value safe in SQL. Nor does `pq.QuoteLiteral(x)` inside another pair of quotes, an escaped text that is cut after it, or a `strings.NewReplacer` that puts a quote or a value of the caller in.
- **`tokencheck`** asks for a comparison of the issuer and the audience: a log line that shows them is none. It reports `"none"` and `SigningMethodNone`, `ParseUnverified` after a check such as `verifyNotRevoked`, claims without an end that only went to a function that reads them, and a dropped error beside the `Valid` of another token.
- **`httperrortext`** follows a variable that holds the error's text on one of the ways to the answer, a writer in a field (`s.w.WriteHeader(500)`), a text put in a field or a map (`p.Detail = err.Error()`), and the answers of Gin, Echo, Fiber, gRPC and Connect v1.
- **`httpclienttimeout`** reports an `http.Transport` that sets no limit, such as one with only a `TLSClientConfig`, and a client beside another one whose request has the deadline. A client that is only copied, when each copy gets a `Timeout`, passes. So does one that stands in for a nil client, when the requests carry the caller's context.
- **`boundedio`** counts a limit only where every way to the read has gone through it, and a middleware only for the handlers it gets, when the package shows them.
- **`stalewrite`** takes `FOR UPDATE` for a lock only in a query that runs before the write: not in a log line, nor in a comment in the SQL.
- **`failopen`** reads `nil != err`, and a named result that is set to `true` before a bare `return`.
- **`pooledsession`** reads the statements of a `pgx.Batch` and of `Prepare`, and reports a temporary table without `ON COMMIT DROP`, `PREPARE` and `DEALLOCATE`. A temporary table passes in a package that opens SQLite and names no other database, since SQLite has no `ON COMMIT DROP`.
- **`txscope`** reads generic helpers whose callback gets the transaction.
- **`slogsafe`** knows bodies that `encoding/json/v2` and the kit's `validate` decoded.
- **`secretequal`** passes the same field of two values of one type, which asks whether it changed: `cluster.Token != updated.Token`. A password, a name such as `req` or `given`, and a value that was decoded or built from a request are still reported.
- **`jsonv2omitempty`** passes a struct with a `toml` or `yaml` tag that its package never encodes, and an exported struct under `internal/` that is named as an input, such as `ResetRequest`, and that its package neither fills in nor encodes.
- **`coding-kit` needs less memory:** `gooselock` and `validatetag` no longer index the syntax of every dependency. On a repository of 4,900 files, that index alone took over 2 GB.

### Fixed
- **`gooselock` never reported `goose.Up` and the other package-level functions with the real goose.** goose calls `SetDialect` itself, and the analyzer took that for a dialect of yours that has no locker.

### Removed
- **`sqlrowserr`** no longer runs in `coding-kit`: `rowserrcheck` of `golangci-lint` finds the same and reads `pgx` too. Without `golangci-lint`, run the [pass of `golang.org/x/tools`](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/sqlrowserr) by itself.

## 0.5.0

**Three new analyzers, and more code is read,** so a project that passed 0.4.2 can get new reports.

### Added
- **`ginabort`** reports a Gin middleware that refuses a request and doesn't stop it.
- **`regexloop`** reports a pattern that is compiled again on each turn of a loop.
- **`pooledsession`** reports a setting, a lock or a `LISTEN` that stays behind on a connection of the pool. `-pooledsession.strict` asks more.

### Changed
- **`tokencheck`** asks `golang-jwt` for the methods, the issuer and the audience that you accept.
- **`secretequal`** reads the hash of a PIN or a code, access keys and private keys, and lists of secrets from the environment, also through `os.LookupEnv`, `cmp.Or` and `strings.Trim`.
- **`slogsafe`** reads `r.Header["Authorization"][0]`, request bodies and sign-in codes.
- **`sharedcache`** reads `CDN-Cache-Control`.
- **`boundedio`** reads `FormFile` and `ParseMultipartForm`.
- **`txscope`** follows a handle under another name, and callbacks of your own helpers.
- **`origincheck`** follows a comparison in a loop.

## 0.4.2

### Highlights
- **Two analyzers could crash:** `gooselock` on `goose.RunContext(args())`, and `jsonv2omitempty` on a type that holds itself through an alias.
- **`sqltext` reads GORM and bun,** and more of `sqlx`.
- **Most analyzers follow code further,** so a project that passed 0.4.1 can get new reports.
- **`boundedio` accepts a body limit in your own middleware,** so you can delete the exceptions that you wrote for it.

### Added
- **`sqltext` reads GORM** (`Raw`, `Exec`, `Where`, `Order`, `Select`, `Joins`), **bun** (`NewRaw`, `Where`, `ColumnExpr`) and more of **`sqlx`** (`NamedExec`, `PrepareNamed`, `Get`, `Select`, `Preparex`, `MustExec`), also with `-sqltext.strict`. `g.Where("name = ?", text)` passes, and so do GORM's filters in a map or a struct.
- **`boundedio` reads `c.Request.Body` in Gin,** and no longer takes `bufio.NewReader`, `io.TeeReader` or `io.NopCloser` for a limit. A request body that `compress/zlib` or `compress/flate` unpacks is a decompression bomb too, as with `gzip`.
- **`connstream` reports `ReadString` and `ReadBytes` of a `bufio.Reader` on a connection:** they grow until the other side sends the delimiter. Use `ReadSlice` or a `bufio.Scanner`. It also follows a connection through `var r io.Reader = conn`, a type alias and a second reader.
- **`failopen` reads a function in a variable or a field,** `CanView: func() bool {…}`, and an answer that a failure sets to true: `if err != nil { ok = true }; return ok`. That counts too when `break`, `continue` or `goto` skips the later answer.
- **`txscope` knows `sqlx`:** `*sqlx.Tx`, its methods, and functions such as `sqlx.Get(db, …)`. It follows a copy, `outer := s.db`, and a helper named `execTx`.
- **`tokencheck` accepts less as proof.** A check in the other branch no longer counts, and neither does `oauth2.Token.Valid()`, which reads no signature, or an `exp` that is set on something else. An `id_token` that may also come from the request is reported.
- **`websocketorigin` reports a pattern that matches a site anyone can register:** `**`, `https://*`, `*:3000`, `*.com`, `*example.com` and `*-myapp.com`, also through `append`. `*.example.com`, `localhost:*` and `chrome-extension://*` pass.
- **`httpclienttimeout` no longer takes a transport for a limit** when it has none: `Transport: nil`, `http.DefaultTransport` and `&http.Transport{}`.
- **`shutdown` reports a context that has already ended:** `<-ctx.Done(); srv.Shutdown(ctx)` drains nothing, and neither does a `WithTimeout` made from that `ctx`. Make it from `context.WithoutCancel(ctx)`. `WithCancel`, `WithValue` and `WithoutCancel` of a root context have no limit, and are reported.
- **`secretequal` reads `slices.Equal`, `reflect.DeepEqual`, `strings.Compare(a, b) == 0` and `bytes.Compare(a, b) == 0`,** and knows the name `passphrase`.
- **`httperrortext` reads Connect:** `connect.NewError(connect.CodeInternal, err.Error())` and `connect.Errorf`, with a code that becomes a 5xx. Send a public message, and attach the error with `WithCause`.
- **`hostlink` reads `r.Header["X-Forwarded-Host"][0]`, `cmp.Or(r.Host, "example.com")`** and several assignments on one line.
- **`telemetrykeys` reads `metric.WithAttributeSet(attribute.NewSet(…))`** and a literal `attribute.KeyValue{Key: "user.email", …}`.
- **`testclock` follows a wait through a variable,** `timer := time.NewTimer(d); <-timer.C`, and reports a loop over `time.NewTicker(d).C` that ends by count.
- **`validatetag` reports a rule such as `min=1` on an `any` field that JSON fills:** `validator` panics when the document sends `true`. `required`, `eqfield`, a field with `json:"-"` and a named interface pass.
- **`droppedcheck` reads `go hasRole("u")`,** and `hasRole(user string, roles ...string)`, which it took for a format function.
- **`massassign` reads GORM's `Updates(&in)`.**
- **`passwordhash` follows a password that is reshaped first:** by `strings.ToLower`, `strings.Join`, `bytes.Join`, `slices.Concat`, a slice or a pointer. It also reads `io.Copy(h, strings.NewReader(password))`.
- **`unfailabletest` reads `Equalf`, `EqualValuesf`, `Exactlyf`, `NotEqualf` and `NotEqualValuesf`** with two constants.

### Fixed
- **`gooselock` crashed when one call fills every argument,** as in `goose.RunContext(args())`. It also reads `(goose.Up)(db, dir)` now.
- **`jsonv2omitempty` never ended on a type that holds itself through an alias.** It now follows aliases, and leaves a number type with its own `MarshalText` or `MarshalJSON` alone.
- **`boundedio` reported bodies that have a limit.** Your own middleware counts now when it sets `r.Body = http.MaxBytesReader(…)` and then runs the next handler, also through Gin's `c.Next()`. A helper passes when every caller sets the limit first. An exported one outside `package main` is still reported, because callers elsewhere can't be seen. A request that your program sends passes too, and so does a body put back from memory.
- **`sqltext` knows more ways to check a name:** `err := validate(x)` and then `if err != nil`, `slices.Index(list, x) == -1`, a `switch` with no tag, `errors.Join(validate(a), validate(b))`, `validName(x) == false`, `parseColumn(x) == nil`, a helper that panics, and a logger's `Fatalw`. A check that `break`, `continue` or `goto` jumps past proves nothing.
- **`connstream` accepts a connection type with its own `Read` that counts,** and a limit that replaces the reader, `r = io.LimitReader(r, maxMessage)`.
- **`httpclienttimeout` accepts a client that is replaced by one with a limit,** and `(&http.Client{}).Do(req.WithContext(ctx))` when `ctx` has a deadline.
- **`shutdown` accepts `Close` after a helper that drains,** and a deferred `Close` beside `Shutdown`.
- **`slogsafe` accepts a struct that holds only numbers, flags and times,** at any depth: `struct{ From, To time.Time }`.
- **`tokencheck` accepts claims that a loop copies,** and an expiry that your own method sets, `c.setExpiry(ttl)`.
- **`testclock` accepts `if !timer.Stop() { <-timer.C }`,** and no longer says that `time.Tick` leaks.
- **`unfailabletest` accepts a test whose code can panic or wait:** `v.(I)`, `rows[0]` and `<-done`.
- **`plainhttp` accepts `http://localhost.:8080/`.**
- **Names that only look like a secret or a permission pass:** `cursorToken`, `syncToken` and `idempotencyToken` in `secretequal`, `hashedPassword` and `encryptedPassword` in `passwordhash`, and `accessLogEnabled`, `shouldAuth` and `isAuthError` in `failopen`.

## 0.4.1

### Highlights
- **Upgrade if you log structs with `slog`.** 0.4.0 trusted a `String()` that hides the password, and the JSON handler never calls it.
- **Two new analyzers, `secretanswer` and `unreadcase`,** for secrets in HTTP answers and unread fields in table-driven tests. They are on, so a project that passed 0.4.0 can get new reports.

### Added
- **`unreadcase` reports a field of a test table that the test never reads,** such as a `wantErr` that some cases set and no line checks. It says nothing when a case or the table is used whole, as in `run(t, tt)`.
- **`secretanswer` reports a secret in an HTTP answer:** a struct or a map with a `Password` or a `PasswordHash` that `encoding/json/v2` writes to an `http.ResponseWriter`, and a token that is the whole answer, as in `fmt.Fprint(w, accessToken)`. It follows the value through a variable, `json.Marshal` and your own `writeJSON`. `{"access_token": …}` passes: an endpoint may hand its owner a new token.
- **`slogsafe` reports `os.Environ()`, an `http.Cookie`, and a field named for the hash of a password,** such as `password_hash`.

### Fixed
- **`slogsafe` no longer trusts `String()`.** `slog.NewJSONHandler` never calls it, so a struct with a `Password` and a `String` that hides it was written as `{"Password":"hunter2"}`. Give the type a `LogValue`. A struct with a `String` and no field named for a secret still passes.
- **`slogsafe` reports a value whose `LogValue` has a pointer receiver:** `slog` can't call it on the value. Log the pointer, or give `LogValue` a value receiver.
- **`slogsafe` accepts a struct that writes its own JSON,** with `MarshalJSON`, `MarshalJSONTo` or `MarshalText`. `slog.NewTextHandler` calls only the last one.

## 0.4.0

### Highlights
- **SQL injection through `pgx` is reported.** Until now nothing in the kit saw it, `gosec` included.
- **Twelve new analyzers.** They are on, so a project that passed 0.3.1 can get new reports.

### Added
- **A page for every analyzer**, in [docs/](https://github.com/WolfieLeader/coding-kit/tree/main/kits/go/analyzers/docs): what it catches and why, how bad the mistake is ([Critical, High, Medium or Low](https://github.com/WolfieLeader/coding-kit/blob/main/kits/README.md#severity)), code that it reports, and code that it accepts. A test runs every example, so a page can't be wrong.
- **`sqltext` reports a value that becomes part of a query's text**, in `database/sql`, `pgx` and `sqlx`. It follows the text through variables, builders, fields and functions, also in another package or a library, and knows the request in Gin, Echo, Fiber and chi. A name that you check against your own list passes, and so does one that you quote.
- **`-sqltext.strict` asks one question of every query:** was its text written in the code? A text that a caller picks is a `query.SQL` from the kit's [new template](https://github.com/WolfieLeader/coding-kit/tree/main/kits/go/templates/query), in which the compiler refuses a value. The rule's page lists [what it misses](https://github.com/WolfieLeader/coding-kit/blob/main/kits/go/analyzers/docs/sqltext.md#strict-nothing-to-guess).
- **Eleven analyzers for attacks that nothing reported.** Of the [57 attack samples in Go](https://github.com/WolfieLeader/coding-kit/blob/main/atlases/application-security/bench.md), the kit now names 48; it was 32.
  - **`tokencheck`:** a JSON Web Token that is read without its signature, or signed with no end.
  - **`requestcode`:** a request that writes a template, picks a plugin or is read with `encoding/gob`.
  - **`stalewrite`:** an `UPDATE` that counts on a value read before, so that one of two requests is lost.
  - **`massassign`:** a body that sets `IsAdmin`, or the owner of a row.
  - **`origincheck`:** a site matched by a part of its name, or an answer that every site may read with the visitor's cookie.
  - **`hostlink`:** a link in a mail or a page whose site comes from the request's own `Host` header.
  - **`sharedcache`:** `Cache-Control: public` on an answer that was made for one visitor.
  - **`failopen`:** a check of someone's rights that says yes when it failed itself.
  - **`droppedcheck`:** a check, such as `hmac.Equal`, whose answer nobody reads.
  - **`passwordhash`:** a password in a fast hash such as SHA-256.
  - **`plainhttp`:** a request to another machine over `http://` or `ws://`.

### Fixed
- **`invisiblechar` sees data hidden in joiners.** Four zero-width joiners in a row, one between two English letters, or one between two variation selectors passed. So did characters that few programs show: old format characters (U+206A-206F), those of music and shorthand, and code points without a character yet.
- **`boundedio` sees more reads, and more limits.** `buf.ReadFrom(r.Body)`, `xml.NewDecoder(r.Body)` and `body := r.Body` passed. What `http.MaxBytesHandler` limits, and a function below the limit, were reported.
- **`wirealloc` sees a length in the call itself** (`make([]byte, binary.BigEndian.Uint32(b))`), one with something added to it, one that sizes a map or a channel, and one of two that a line reads (`keys, vals := …, …`). What a length leaves of a buffer (`len(b) - n`) passes.
- **`httpclienttimeout` accepts `new(http.Client{Timeout: t})`,** and a client in a field, `s.client`, that gets its `Timeout` on a later line of the same function. It reports one in a list (`[]*http.Client{{}}`).
- **`jsonduration` no longer recommends a tag that Go refuses.** Go 1.27 [dropped the `format:` tag option](https://go.dev/issue/79071) before the release, so `json:"timeout,format:nano"`, which the report asked for, fails at run time, also with `json.WithMarshalers`. Such a field passed, and is now reported, and so is a `time.Time` with the option. The report names what works: a named type with `MarshalText` and `UnmarshalText`, a number that names its unit, or `json.WithMarshalers` and `json.WithUnmarshalers`.
- **`jsonduration` passes the fixes that it names.** A call whose options may say how to write a `time.Duration` was reported (`json.WithMarshalers`, `FormatDurationAsNano`, or options that come from elsewhere), and so was a struct that writes itself with `MarshalText` or `AppendText`.
- **`jsonduration` leaves generated files out**, as the others do.
- **Each report of `coding-kit` ends with the name of its analyzer**, such as `(sqltext)`: the name of its page, and of the flag that turns it off. **Breaking** for a script that compares or parses the whole message.
- **A name with no word in it, such as `__`, crashed `secretequal`**, and could crash `slogsafe` and `pgxrowsaffected`. `secretequal` also passes a password and its confirmation in two variables.
- **A file that imports `testify` is test code**, wherever it lies, as one that imports `testing` is.
- **`secretequal` passes two questions that only look like a check.** `a.Token != old.Token || a.Name != old.Name` asks whether anything changed, and `strings.EqualFold(token, "close")` reads a word of a header.
- **`secretequal` sees a secret inside a text.** `header == "Bearer "+cfg.Token`, `fmt.Sprintf("Token %s", token)` and `os.Getenv("ADMIN_TOKEN")` passed.
- **`httperrortext` sees the text on its way out.** An error's text in a variable, in your own `writeError(w, 500, err.Error())`, or written after `w.WriteHeader(500)` passed, also through `enc := json.NewEncoder(w)`. In a `cli` it reports nothing: the client is the person who started the program, and wants to read what failed.
- **`pgxrowsaffected` follows a transaction into a value of your own** (`q := querier{tx: tx}`), and passes an `UPDATE` that only empties columns, as it does a delete.
- **`scannererr` leaves tests out.** A test whose scan was cut short fails on the line that it misses.
- **`mainrootctx` passes the stop signal's own context:** `signal.NotifyContext(context.Background(), os.Interrupt)` in a `run()` that gets no context, also with the signals in a list (`stopSignals...`).
- **`testclock` passes a constant wait of 10 minutes or more.** `go test` kills the test before that, so it stands for a process that hangs.
- **`timeequal` passes the times of two files** (`a.ModTime() != b.ModTime()`), which hold no monotonic clock.
- **`jsonv2omitempty` leaves out a private struct that only a test fills in**, and reports one that is encoded in a list, a map or a field of another.
- **`txscope` knows a transaction by its type.** The callback of a helper with a name of its own passed, although it got a `pgx.Tx` or `*sql.Tx`. A `go` statement in the callback is no longer reported, nor `wg.Go(func() { … })`: a goroutine must not share the connection. Tests are left out.
- **`txscope` sees more ways to the outer handle:** `store.Pool` of another package, one that a function returns (`s.handle().Exec`), one beside a transaction that the callback ignores (`_ pgx.Tx`), and a query on `r.db` of GORM. A subquery that GORM writes into `tx.Where(…)` passes. A method of sqlc that gets the `tx` as an argument passes.
- **`shutdown` follows a variable.** `ctx := context.Background(); srv.Shutdown(ctx)` passed, and so did a list of signals without `SIGTERM`. `signal.Notify(ch)`, which catches every signal, was reported.
- **`websocketorigin` and `telemetrykeys` follow a variable,** of the function or of the package. `patterns := []string{"*"}` passed, and so did labels in a variable, or added with `append`.
- **`franzgo` sees a dropped result in more forms:** `_ = cl.PollFetches(ctx)`, `var f = cl.PollFetches(ctx)`, and a `ProduceSync` beside another value.
- **`unfailabletest` passes a sum with `unsafe.Sizeof` in it,** as it does the size alone.
- **`slogsafe` looks into lists and maps.** `slog.Info("paid", "cards", cards)` wrote every field of each card, also when the struct has a `LogValue`: slog calls it only on the value itself.

## 0.3.1

### Changed
- **Six analyzers now hold the same line as the TypeScript kit**, on [cases written once for both](https://github.com/WolfieLeader/coding-kit/tree/main/invariants):
  - **`testclock`:** a pause between two looks at a condition passes. A loop that looks only at the clock, its own counter or a table's row is still a fixed wait, and `<-time.NewTimer(d).C` is flagged. `time.NewTicker` in a variable is not: on public code it polled a real database or process.
  - **`slogsafe`:** flags a field whose name ends in a secret (`auth_token`, `userPassword`, `x-api-key`), unless a redacting or hashing call, a constant or a `LogValue` method hides the value. A struct of only numbers and flags passes.
  - **`telemetrykeys`:** a key must end in the word, so `email.domain`, `hashed_email` and `next_page_token` pass, and `token_value`, `authorization`, `jwt` and `url.query` are flagged. `user.id` passes on a span, and not on a metric.
  - **`txscope`:** flags an outer handle that the callback passes to a function which doesn't get the transaction too. A place inside two transactions is reported once.
  - **`httpclienttimeout`:** a local client whose requests carry a context with a deadline passes, and so does an explicit `Timeout: 0`.
  - **`invisiblechar`:** the flags of England, Scotland and Wales pass, and so does a zero-width space between Thai, Lao, Khmer or Burmese letters, where it marks a line break.
- **Four analyzers ask for proof before they report.** On [8 public repositories](https://github.com/WolfieLeader/coding-kit/blob/main/corpus/SCORES.md), the analyzers that were often wrong went from 4 to 1:
  - **`boundedio`** reports request bodies and gzip streams. A response body passes: the program picked who answers.
  - **`pgxrowsaffected`** passes an `UPDATE` by `id` inside a transaction or for a row already read, unless it moves the row on from one `status`. An update by version or by a one-time token is reported everywhere.
  - **`secretequal`** counts `token` and `signature` only in a file that imports a server package, `crypto/hmac` or `crypto/subtle`, and passes a digest from a `Hash…` function. A token that says what it grants (`resetToken`) counts in every file, and so does `"Bearer "+token`.
  - **`jsonv2omitempty`** passes a private struct that the package only decodes.
- **A file that imports `testing` is a test file** for every analyzer, whatever its name, unless it calls `testing.Testing()`.

### Fixed
- **`pgxrowsaffected`:** flags an `UPDATE` only when its `WHERE` picks one row: by its `id` or `uuid` (or `payment_id` of `payments`), by a version check (`account_id = $1 AND version = $2`), or by an unused token (`token = $1 AND used_at IS NULL`). An `UPDATE` by `id` alone passes when the function already read the row with that same `id`.
- **`secretequal`:** settings and counts about a secret (`tokenUsage`, `tokenEndpoint`, `apiKeyEnv`), token hashes (`tokenHash`), and one field of two values both named as stored (`row.Token`, `current.Token`) pass. An HMAC's sum is reported whatever its name.
- **`unfailabletest`:** an assertion on a named string constant, or on two named constants, passes: it pins a value on purpose.
- **`jsonduration`:** a type with its own JSON methods is checked only at the `encoding/json/v2` calls that reach it, and only in a direction it has no method for. The call check now also reads structs with no name.
- **`timeequal`:** `t != t.UTC()` passes. It asks whether `t` is in UTC, which `Equal` cannot answer.

## 0.3.0

### Breaking
- **The command is `coding-kit`:** `go tool coding-kit ./...`, from `kits/go/analyzers/cmd/coding-kit`, was `kit-vet`. Its GitHub Releases are titled `coding-kit-go@vX.Y.Z`.
- **`CODING_KIT_ROLE`** replaces `AGENTIC_KIT_ROLE`, the old name of the repository.

### Added
- **`connectvalidate`:** flags `connect.NewServer()` (connect-go v2) with no interceptors in a package that never imports `connectrpc.com/validate` or `buf.build/go/protovalidate`, so each handler gets its request message unchecked and the `buf.validate` rules never run. Fix: `connect.NewServer(validate.NewServerInterceptor())`.
- **`gooselock`:** flags goose runs that take no lock: the package-level `Up`, `Down`, `Redo`, `Reset` and `Run` functions, and `NewProvider` without `WithSessionLocker` or `WithLocker`. Two deploys that migrate at once then both apply the same migration. Read-only `Run` commands and dialects goose has no locker for (all but PostgreSQL and MySQL), set in the package or one it imports, pass. Fix: `goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithSessionLocker(locker))`, with `locker` from `lock.NewPostgresSessionLocker`. It replaces the SQL kit's text check of Go files.
- **`httperrortext`:** flags `http.Error` with a constant 5xx status and a message built from an error's text (`err.Error()`, or an error in `fmt.Sprint`/`Sprintf`/`Sprintln`). A server error's text can name hosts, users, paths, SQL or secrets. Fix: log the error and send `http.StatusText(code)`. The TypeScript kit's `no-sensitive-output` holds the same line for responses.
- **`invisiblechar`:** flags characters that render as nothing in Go source: zero-width space, soft hyphen, direction marks, Hangul fillers, invisible operators, tag characters and stacked variation selectors. It reads the characters bidichk, asciicheck and the Go scanner leave out, the same set as the TypeScript kit's `no-invisible-characters`.
- **`validatetag`:** flags go-playground/validator `validate` struct tags that panic the first time validator checks the type, or that never check what they say. It reads typo'd rule names (`Required` for `required`) that neither the package nor one it imports registers, empty rules, spaces around a rule (`required, email`), `keys`/`endkeys` out of place, `dive` on a non-list, rules on a kind they panic on (`min` on a bool, `datetime` on a `time.Time`), numbers they cannot read (`max=1.5` on an int, `gte=-1` on a uint), `unique` on elements validator cannot hash (`[][]string`) or naming a field there is none of, `spicedb` with a parameter it does not know, `oneof` values an int never equals, cross-field rules (`eqfield`, `required_if`, `required_with`, …) that name a missing field, often its JSON name, `required_if=Count nil` on a number, which panics once `Count` is set, `required` after `omitempty` or `omitzero`, and tag keys one or two edits from `validate`. Unexported fields are skipped, as validator skips them. Each finding was checked against validator v10.30.6; on validator's own test suite it reports the 27 tags the suite expects to panic or never check, and nothing else.
- **`websocketorigin`:** flags `github.com/coder/websocket` `AcceptOptions` with `InsecureSkipVerify: true` or an `OriginPatterns` entry `"*"`, which let any web page open the socket with a visitor's cookies (cross-site WebSocket hijacking).

### Fixed
- **`slogsafe`:** reports a logged `url.URL`, `*url.URL` (`r.URL`), `*url.Userinfo` (`u.User`, whose `String` keeps the password), `url.Values` or `*url.Values` (`r.Form`, `&r.Form`), and the text of `u.Redacted()` (it hides the password, not the query) and `r.Form.Encode()`. A URL is a `fmt.Stringer`, so it passed as safe, yet `String` keeps the userinfo password and the query, and `slog.TextHandler` prints it.
- **Files that import `"C"`:** every analyzer now checks them. Analyzers see cgo's copy of such a file, headed `// Code generated by cmd/cgo; DO NOT EDIT.`, so each one skipped it as generated. That header no longer counts; the file's own header still does.
- **`testclock`:** reads `//go:build` lines as build constraints, so a file marked `//go:build !integration` is checked as the unit test it is; before, any line that held the text `integration` or `e2e` skipped the file. A positive tag that starts with `integration` or `e2e`, or holds it between `_` or `-` (`integration_tests`, `e2e_test`), still skips it.
- **`txscope`:** reads `pgx.BeginFunc` callbacks, as it did `BeginTxFunc`. A call counts as a database call only on a type whose `Exec` or `Query` takes a context or the SQL first, or on sqlc's `Queries`/`Querier`, so a field named `q` or `conn` that holds a queue or a WebSocket, and `r.URL.Query()`, are no longer reported. A `context.Context` parameter is no longer taken for the transaction because `ctx` ends in `tx`.
- **`wirealloc`:** `make([]byte, min(n, maxFrame))` counts as bounded, and `if n > 0` no longer counts as a check against a maximum.
- **`protojson`:** skips a message with its own `MarshalJSON` or `UnmarshalJSON` (and, for `encoding/json/v2`, `MarshalJSONTo` or `UnmarshalJSONFrom`): that method decides the JSON, often with protojson itself.
- **`shutdown`:** a wrapper's `Close` that calls `http.Server.Close` passes when another method of the same type drains with `Shutdown`.
- **`jsonduration`:** an untagged exported `time.Duration` field of the package's own struct is reported at the `encoding/json/v2` `Marshal` or `Unmarshal` call that reaches it, as another package's already was; v2 fails on it at run time ("no default representation"). An untagged field no v2 call reaches is still left alone.
- **`telemetrykeys`:** reads the labels of `promauto.With(reg).NewCounterVec` and the other `Factory` methods. A `Bool` attribute (`email.verified`) and a key with a qualifier after the word (`password.length`, `email.template`, an `email_type` label) are no longer reported: they cannot hold the data.
- **`franzgo`:** a `Close` or `LeaveGroup` in a partition callback now advises `go cl.LeaveGroup()`, not `LeaveGroupContext(nil)`, which staticcheck's SA1012 (on in every profile) reports.
- **`mainrootctx`:** reads only `main.go`, the file `forbidigo` allows a root context in, so a `package main` helper in another file is no longer reported twice. Its message now names `context.WithTimeout(context.WithoutCancel(ctx), d)` for shutdown work: a timeout taken from the signal context, already canceled, drains nothing.
- **`pgxrowsaffected`:** reads only an `UPDATE` of one row: SQL whose `WHERE` clause is only terms joined by `AND`, each `column = $n` (or `?`, `@name`), `column = 'literal'` or `column IS [NOT] NULL`, with at least one parameter term, such as `WHERE id = $1 AND status = 'pending'`. Comments are ignored. A bulk or sweeper update (no `WHERE`, `WHERE expires_at < now()`, `id = ANY($1)`, `WHERE status = 'pending'`) may match no row, so it is no longer reported. `Update*` methods are still read, since their SQL is not in sight.
- **`unfailabletest`:** an assertion on an enum of the package under test (a constant whose type is declared beside it, `assert.Equal(t, 1, int(StatusPaid))`) is no longer reported: pinning its value guards the numbers stored or sent.
- **`secretequal`:** reports an HMAC's `Sum` (from `hmac.New`), or a variable set from one, compared in variable time, also through one `hex`/`base64` `EncodeToString` or `string(...)` and a constant prefix: `bytes.Equal(messageMAC, expectedMAC)` after `expectedMAC := mac.Sum(nil)` (`crypto/hmac`'s own example with `hmac.Equal` swapped out), and a webhook's `sig == "sha256="+hex.EncodeToString(mac.Sum(nil))`. A plain hash's `Sum` (`sha256.New`, `crc32`) is a checksum anyone can compute, so it passes. Two fields of one value (`r.Password != r.PasswordConfirm`) are no longer reported: the caller sent both.
- **`jsonv2omitempty`:** gates by package, as `jsonduration` does: a struct declared in a file without the `encoding/json/v2` import is checked when another file of the package imports it. A file that imports `encoding/json` (v1) and not v2 is still left alone.
- **`go 1.27.0`:** the module asks for Go 1.27.0, not 1.27.5, so adding it leaves a consumer's `go` line alone; nothing it uses needs a patch release.
- **`pgxrowsaffected`:** reads a comment marker inside a string literal as text, so `UPDATE notes SET body = '-- todo' WHERE id = $1` is reported; before, the `--` hid the `WHERE` clause. A key written inside a literal (`WHERE body = 'id = $1'`) no longer counts as a parameter term.
- **`validatetag`:** reads tag keys as `reflect.StructTag.Lookup` does, so a key whose value never closes its quote is no longer reported as a misspelled `validate`.

## 0.2.0

### Added
- **First tagged release.** `kit-vet` runs 20 passes: 18 custom analyzers (`boundedio`, `connstream`, `franzgo`, `httpclienttimeout`, `jsonduration`, `jsonv2omitempty`, `mainrootctx`, `pgxrowsaffected`, `protojson`, `secretequal`, `shutdown`, `slogsafe`, `telemetrykeys`, `testclock`, `timeequal`, `txscope`, `unfailabletest`, `wirealloc`) and the upstream `scannererr` and `sqlrowserr` passes from `golang.org/x/tools`, which `golangci-lint`'s `govet` does not run yet.
