# The bench: 71 attacks and 7 slow habits

Which check reported each [sample](samples.md): TypeScript, Go and Blood on 2026-12-24, the others on 2026-12-23.

- **TypeScript:** Oxlint with this repository's rules, and its Opengrep rules (`coding-kit.path-traversal`, `coding-kit.ssrf`).
- **Go:** golangci-lint with this repository's configuration, and its own analyzers. `G…` is a rule of gosec.
- **Blood:** the Blood kit's checks, `blood lint` and the compiler, which refuses the sample marked `compiler`.
- **CodeQL:** CLI 2.27.7 with `security-extended`, for TypeScript and Go. It reads no Blood. The column names the language where it reported the sample.
- **Betterleaks** ran on all three languages.
- `·` means no sample in that language. A report about something else in the sample, such as a style rule, isn't counted.

| | Attacks | Slow habits |
| --- | ---: | ---: |
| TypeScript | 58 of 68 | 0 of 6 |
| Go | 48 of 57 | 1 of 6 |
| Blood | 35 of 44 | 0 of 2 |
| CodeQL TypeScript | 6 of 68 | 0 of 6 |
| CodeQL Go | 11 of 57 | 0 of 6 |

A table's number is out of the samples in that language, so the languages aren't comparable with each other: TypeScript has 68 attack samples, Go 57 and Blood 44. 44 attacks have a sample in all three.

Two things that the misses come from:

- **CodeQL reports a value only when it knows where the value came from.** Its [supported frameworks](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/) don't list Hono (TypeScript) or pgx (Go), which the samples use, and in some samples the value is a parameter of a function, not part of a request. On a program built with Express and `database/sql` it would report more.
- **gosec's SQL rules know `database/sql` and not pgx.** G201 and G202 (v2.30.0, `rules/sql.go`) and the taint rule G701 (v2.31.0) have only `database/sql` as the place where a query runs. This repository's own `sqltext` reads both.

## A01 Broken access control

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [Input in a file path](samples.md#path) | `coding-kit.path-traversal` | `G703` | `file-path` | Go |
| [The caller chooses the URL that the server fetches](samples.md#ssrf) | `coding-kit.ssrf` | `G704` | `request-url` | Go |
| [The caller chooses where a redirect goes](samples.md#redirect) | `safe-redirect` | `G710` | `request-url` | Go |
| [A route that deletes and asks for no session](samples.md#no-auth) | missed | missed | missed | missed |
| [A signed-in user reads another customer's row by its id](samples.md#owner) | missed | missed | missed | missed |
| [An allowed site matched by the end of its name](samples.md#origin) | `require-origin-check` | `origincheck` | `origin-check` | TypeScript |
| [A guard that answers 403 and doesn't stop](samples.md#no-return) | `no-dropped-check` | `gocritic` | `unused_pure_result` | missed |
| [The whole body is written to the row, `isAdmin` included](samples.md#mass-assign) | `require-server-input-validation` | `massassign` | `body-struct` | missed |
| [A form on another site changes data with the visitor's cookie](samples.md#csrf) | missed | missed | missed | missed |
| [An upload is saved under the name that the caller gave it](samples.md#upload) | `coding-kit.path-traversal` | `G703` | `file-path` | missed |
| [A file in an archive names a path outside the folder](samples.md#zip-slip) | · | `G305` | · | missed |
| [A message from any window is obeyed](samples.md#post-message) | `require-origin-check` | · | · | TypeScript |
| [A signed-in answer that a shared cache may keep](samples.md#cache) | `no-public-cache-with-cookie` | `sharedcache` | `shared-cache` | missed |
| [A socket that any site can open with the visitor's cookie](samples.md#websocket) | `websocket-server-security` | `websocketorigin` | · | missed |

## A02 Security misconfiguration

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [A session cookie that scripts can read and that plain HTTP carries](samples.md#headers) | `require-secure-cookie-flags` | `G124` | `cookie-flags` | Go |
| [The certificate check is off](samples.md#tls-off) | `no-tls-verify-off` | `G402` | · | Go |
| [Any site may read the answer with the visitor's cookie](samples.md#cors) | `hono-security-and-rpc` | `origincheck` | `origin-check` | missed |
| [An XML file names a file on the server, and the parser puts it in](samples.md#xxe) | `no-code-from-input` | · | · | missed |
| [A signed-in page that any other site can put in a frame](samples.md#clickjacking) | missed | missed | missed | missed |
| [A lenient parser reads a request differently from the proxy in front of it](samples.md#smuggling) | `no-code-from-input` | · | · | missed |
| [A debug page is open to everyone](samples.md#debug-route) | `env-only-in-config`<br>`no-sensitive-output` | missed | · | missed |

## A04 Cryptographic failures

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [A secret compared with `==`](samples.md#compare) | `no-plain-secret-compare` | `secretequal` | `secret-type` | missed |
| [A password stored as a fast hash](samples.md#fast-hash) | `no-weak-crypto` | `passwordhash` | `weak-crypto` | TypeScript, Go |
| [AES-GCM with the same nonce each time](samples.md#fixed-iv) | `no-weak-crypto` | `G407` | `weak-crypto` | missed |
| [A reset token from a random generator that can be guessed](samples.md#weak-random) | `no-restricted-properties` | `G404` | `weak-crypto` | missed |
| [MD5 says whether a file is the one that was signed](samples.md#weak-hash) | `no-weak-crypto` | `G401`<br>`G501` | `weak-crypto` | missed |
| [A card number travels without encryption](samples.md#plain-http) | `no-plain-http` | `plainhttp` | missed | missed |

## A05 Injection

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [SQL text built from a request's parameter](samples.md#sql-request) | `no-raw-sql-sinks` | `sqltext` | `sql-text` | missed |
| [SQL text built in the call](samples.md#sql-direct) | `no-raw-sql-sinks` | `sqltext` | `sql-text` | missed |
| [SQL text appended to a variable](samples.md#sql-append) | `no-raw-sql-sinks` | `sqltext` | `sql-text` | missed |
| [SQL text from a function in the same file](samples.md#sql-helper) | `no-raw-sql-sinks` | `sqltext` | `sql-text` | missed |
| [SQL text passed to our own wrapper of the driver](samples.md#sql-wrapper) | `no-raw-sql-sinks` | `sqltext` | `sql-text` | missed |
| [The caller names the ORDER BY column](samples.md#sql-order) | `no-raw-sql-sinks` | `sqltext` | `sql-text` | missed |
| [Operator injection: an unchecked body becomes a filter](samples.md#operator) | `require-server-input-validation` | · | · | missed |
| [Input in the text that a shell runs](samples.md#shell) | `no-shell-exec` | `G204` | `shell-text` | missed |
| [Input that starts with `-` becomes an option of a program](samples.md#option) | `no-shell-exec` | `G204`<br>`G702` | `program-option` | Go |
| [HTML built from input on the server](samples.md#html) | `no-raw-html-answer` | `G705` | compiler | Go |
| [The same, through the library's own escape hatch](samples.md#html-escape-hatch) | `no-raw-html-answer` | `G203` | `raw-html` | Go |
| [Input that runs as code](samples.md#eval) | `no-code-from-input` | · | · | missed |
| [A query object from the body, where `{"$ne": null}` matches everyone](samples.md#nosql) | `require-server-input-validation` | · | · | missed |
| [The address bar's text becomes HTML in the browser](samples.md#dom-xss) | `no-raw-html-sinks` | · | · | TypeScript |
| [A comment is shown as HTML in React](samples.md#react-html) | `no-danger` | · | · | missed |
| [The next page comes from the address bar, and can be `javascript:`](samples.md#js-url) | `safe-redirect` | · | · | TypeScript |
| [The caller writes the template itself](samples.md#template) | · | `requestcode` | · | missed |
| [A reset link is built from the Host header](samples.md#host-header) | `no-host-header-link` | `hostlink` | `host-link` | missed |
| [A language model's answer is run as a command](samples.md#model-output) | `no-shell-exec` | `G204` | missed | missed |
| [A shared page is built from a header that the cache doesn't look at](samples.md#cache-poisoning) | `no-public-cache-with-cookie` | `hostlink`<br>`sharedcache` | `shared-cache` | missed |
| [A tool lets a model run any command](samples.md#mcp-tool) | `no-shell-exec` | `G204` | · | missed |
| [Text from a web page becomes an instruction to a model that holds tools](samples.md#prompt-injection) | missed | missed | missed | missed |
| [The caller names the code that is loaded](samples.md#dynamic-import) | `no-code-from-input` | `requestcode` | · | missed |
| [Memory is read past its end](samples.md#memory) | · | `G103` | · | missed |

## A06 Insecure design

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [A balance is read, checked and written in two steps](samples.md#race) | `no-stale-write` | `stalewrite` | `stale-write` | missed |
| [A query of any depth and size runs](samples.md#graphql) | missed | · | · | missed |
| [A transfer of a negative amount takes money from the other side](samples.md#negative-amount) | missed | missed | missed | missed |

## A07 Authentication failures

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [A signed token that never ends](samples.md#jwt-no-expiry) | `require-token-checks` | `tokencheck` | `token-expiry` | missed |
| [A token read without checking its signature](samples.md#jwt-unverified) | `require-token-checks` | `tokencheck` | · | missed |
| [A signing secret with a default](samples.md#secret-fallback) | `env-only-in-config` | `forbidigo` | `secret-in-code` | missed |
| [A signing secret in the code](samples.md#secret-literal) | Betterleaks | `G101`<br>Betterleaks | `secret-in-code` | missed |
| [A login that can be tried without a limit](samples.md#brute-force) | missed | missed | · | missed |
| [A session token where every script on the page can read it](samples.md#token-storage) | `no-token-in-web-storage` | · | · | missed |
| [The sign-in callback takes any code, with no state or PKCE to tie it to this visitor](samples.md#oauth-state) | `require-token-checks` | · | · | missed |
| [The login says which emails have an account](samples.md#user-enumeration) | missed | missed | missed | missed |

## A08 Software and data integrity failures

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [The result of a signature check is thrown away](samples.md#dropped-check) | `no-dropped-check` | `droppedcheck` | `unused_pure_result` | missed |
| [A merge of the body can write `__proto__`](samples.md#proto) | `no-proto-merge` | · | · | missed |
| [A body turned into live objects by a format that trusts its sender](samples.md#deserialize) | `no-code-from-input` | `requestcode` | · | missed |

## A09 Logging failures

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [A password in the log](samples.md#log-secret) | `no-sensitive-output` | `slogsafe` | `secret-type` | Go |
| [A line break in the input writes a false line in the log](samples.md#log-injection) | `structured-logs` | `G706` | · | Go |

## A10 Mishandled errors and limits

| Attack | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [The internal error goes to the caller](samples.md#error-text) | `no-sensitive-output` | `httperrortext` | `error-text` | missed |
| [The check fails and the request goes through](samples.md#fail-open) | `require-catch-binding` | `failopen` | `silent_catch` | missed |
| [A body of any size is read into memory](samples.md#body-limit) | missed | `boundedio` | · | missed |
| [A pattern that takes exponential time](samples.md#redos) | `no-super-linear-backtracking` | · | · | TypeScript |

## Speed

| Mistake | TypeScript | Go | Blood | CodeQL |
| --- | --- | --- | --- | --- |
| [One query for each row of another](samples.md#perf-n-plus-one) | missed | missed | missed | missed |
| [A list with no end is sent to the client](samples.md#perf-no-limit) | missed | missed | missed | missed |
| [A pattern is compiled again for each line](samples.md#perf-regex) | missed | missed | · | missed |
| [Everything at once, with no limit on how many](samples.md#perf-fan-out) | missed | missed | · | missed |
| [Two waits in a row that don't need each other](samples.md#perf-sequential) | missed | · | · | missed |
| [A text built up with `+` in a loop](samples.md#perf-concat) | · | `modernize` | · | missed |
| [A search of one list for each item of another](samples.md#perf-quadratic) | missed | missed | · | missed |

## Where the language itself refuses

| Attack | What refuses it | How it was checked |
| --- | --- | --- |
| HTML built from input, Blood | The compiler wants an `http.SafeHtml` | `blood check` fails on the sample |
| A card number over `http://`, Blood | `http.Client` fails with "http is not allowed", unless the code says `allow_http: true` | Run, 0.0.19 |
| An address inside our own network that the caller picked, Blood | `http.Client` fails with "private address … is not allowed", for `10.0.0.1`, `169.254.169.254` and `localhost` | Run, 0.0.19 |
| Operator injection, Go and Blood | Decoding `{"$ne": null}` into a text field fails | Run, `encoding/json/v2` and `std.json` |
| A `javascript:` URL in `href`, React 19.3.1 | React writes an error in its place. `location.assign` doesn't, so the sample uses that | Run, `renderToString` |
| `SameSite=None` without `Secure`, Blood | `http.Cookie.format` gives `None` | Its documentation, 0.0.19 |
| An XML entity that names a file, Go | `encoding/xml` answers "invalid character entity" | Run, 1.27.5 |
| A slow pattern, Go | `regexp` runs in linear time | Its [documentation](https://pkg.go.dev/regexp) |
