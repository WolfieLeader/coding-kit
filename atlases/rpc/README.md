# RPC: Protobuf schemas, Connect and gRPC

How schema changes, deadlines, message sizes, plaintext transport and request validation behave in the Protobuf and RPC libraries for Go and TypeScript. Checked on 2026-12-20.

- **Method:** npm packages were read from `npm pack <name>@latest`; Go modules from `go mod download`; `buf` was run at the installed v1.76.0. A path with a line is a file of that package or module at that version. Pages on buf.build were read on 2026-12-20.
- **Versions:** `buf` 1.76.0; `@connectrpc/connect`, `-node`, `-web`, `-express`, `-fastify` and `-next` 2.4.2; `@connectrpc/validate` 0.2.0; `@bufbuild/protovalidate` 1.3.2; `@grpc/grpc-js` 1.14.7; `connectrpc.com/connect/v2` v2.2.0; `connectrpc.com/validate` v0.9.0; `google.golang.org/grpc` v1.86.0; `github.com/envoyproxy/protoc-gen-validate` v1.3.4.
- **Limits:** no project was surveyed for how often each default is overridden. Throughput was not measured.

## Schema changes (`buf`)

| Fact | Source |
| --- | --- |
| `buf breaking` has four categories, a "strictness ladder": `FILE` (default), `PACKAGE`, `WIRE_JSON`, `WIRE`. "If you don't know which to pick, start with `FILE`" | [breaking rules](https://buf.build/docs/breaking/rules/) |
| `FILE` "Detects changes that move generated code between files"; `WIRE_JSON` is "the recommended minimum level"; "Use `WIRE_JSON` if you're using Connect, gRPC-Gateway, or gRPC JSON" | [breaking rules](https://buf.build/docs/breaking/rules/) |
| A `git` input's `ref` accepts "Any ref that's a valid input to `git checkout`"; `depth` "defaults to 50 if `ref` is used and 1 otherwise" | [inputs](https://buf.build/docs/reference/inputs/) |
| `buf breaking --against '.git#ref=<sha>'` found the merge base 61 commits behind `HEAD` in a local repository, and ran from a `git worktree` | Run, v1.76.0 |
| A renumbered field fails with `Previously present field "2" with name "email" on message "User" was deleted without reserving the number "2"` and exit code 100 | Run, v1.76.0 |
| Against a commit with no `buf.yaml` and no `.proto` file, `buf breaking` fails: `Module "path: "."" had no .proto files` | Run, v1.76.0 |
| The `STANDARD` lint category holds 35 rules, among them `PROTOVALIDATE`: "Checks that protovalidate rules are valid and all CEL expressions compile" | `buf config ls-lint-rules --configured-only`, v1.76.0 |

## Deadlines

| Library | Default | Source |
| --- | --- | --- |
| `@connectrpc/connect-node`, `-web` transports | No deadline. `defaultTimeoutMs` applies to every call; "This can be overridden on a per-request basis by passing a timeoutMs" | connect-node `dist/esm/connect-transport.d.ts:91-95` |
| `@connectrpc/connect` calls | `timeoutMs` unset takes the transport's default; `<= 0` means none ("Set to <= 0 to disable the default timeout") | `dist/esm/protocol/signals.js:52-57`, `dist/esm/call-options.d.ts:7-12` |
| `@grpc/grpc-js` | `const deadline = options.deadline ?? Infinity;` per call; no channel-wide default option | `src/client-interceptors.ts:349` |
| `connectrpc.com/connect/v2` | The `context.Context` of the call; `connecthttp/option.go` has no timeout option | `connecthttp/option.go` |
| `google.golang.org/grpc` | The `context.Context` of the call | — |

## Message size

| Library | Default per message | Source |
| --- | --- | --- |
| `@connectrpc/connect` servers and transports | `readMaxBytes` and `writeMaxBytes` default to `0xffffffff`: "The default limit is the maximum supported value of ~4GiB" | `dist/esm/protocol/limit-io.js:21-22,36-38`, `dist/esm/protocol/universal-handler.d.ts:27-34` |
| `connectNodeAdapter` | Accepts gzip and brotli request compression unless `acceptCompression` is set; Node's zlib inflates up to `readMaxBytes` (`maxOutputLength`) | connect-node `dist/esm/connect-node-adapter.js:25-27`, `dist/esm/compression.js:33-39` |
| `expressConnectMiddleware`, `fastifyConnectPlugin`, `nextJsApiRouter` | Pass their options to `createConnectRouter`. The Fastify plugin registers no-op content-type parsers for the Connect, gRPC and gRPC-Web types; the Next.js adapter sets `bodyParser: false` | express `dist/esm/express-connect-middleware.js:24`, fastify `dist/esm/fastify-connect-plugin.js:41,84-96`, next `dist/esm/connect-nextjs-adapter.js:42,80` |
| `connectrpc.com/connect/v2` clients and handlers | 4 MiB, "matching gRPC's default"; `WithReadMaxBytes(0)` allows any size | `connecthttp/protocol.go:41-43`, `connecthttp/option.go:125-140` |
| `google.golang.org/grpc` | 4 MiB to receive, on server and client | `server.go:61`, `clientconn.go:139` |
| `@grpc/grpc-js` | 4 MiB to receive; no limit to send (`-1`) | `src/constants.ts:63-66` |

## Plaintext transport

| Library | API | Source |
| --- | --- | --- |
| `google.golang.org/grpc` | `insecure.NewCredentials()` "returns a credentials which disables transport security" | `credentials/insecure/insecure.go:30-34` |
| `@grpc/grpc-js` | `credentials.createInsecure()`, `ServerCredentials.createInsecure()` | `src/channel-credentials.ts:167`, `src/server-credentials.ts:69` |
| Connect (Go and TypeScript) | No credentials object: the scheme of the base URL and the HTTP client decide | — |

## Request validation

| Fact | Source |
| --- | --- |
| "protoc-gen-validate (PGV) is archived. New and existing projects should transition to using `protovalidate`." | `github.com/envoyproxy/protoc-gen-validate` v1.3.4 `README.md:7-11` |
| `connectrpc.com/validate` has `NewServerInterceptor` for `connectrpc.com/connect/v2` and `NewInterceptor` for v1; its `go.mod` requires both modules. Client-side use "is discouraged unless the client always has an up-to-date schema" | `validate.go:99,113-114,123`, `connectv1.go:52-54`, `go.mod:8-9` |
| `@connectrpc/validate` exports `createValidateInterceptor`, built on `@bufbuild/protovalidate` | `dist/esm/interceptor.d.ts:29` |

## Packages

| Fact | Source |
| --- | --- |
| The unscoped `grpc` npm package: "This library will not receive further updates other than security fixes. We recommend using @grpc/grpc-js instead." | `npm view grpc deprecated` |
