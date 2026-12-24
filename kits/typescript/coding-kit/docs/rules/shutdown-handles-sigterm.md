# shutdown-handles-sigterm

Stop cleanly on `SIGTERM`, not only on Ctrl-C.

**Severity:** 🟡 Medium · **Stack:** Services, Effect · **Runs:** Node or Bun + Service (prod)

## Why

Docker and Kubernetes send `SIGTERM`, and kill the program a few seconds later. If only `SIGINT` is handled, requests are cut off on each deploy.

## ❌ Bad

```ts
process.on("SIGINT", shutdown);
```

`runFork` handles no signals, so the server never finishes its open requests.

```ts
import { Effect, Layer } from "effect";

Effect.runFork(Layer.launch(Server));
```

## ✅ Good

```ts
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
```

```ts
import { Layer } from "effect";
import { NodeRuntime } from "@effect/platform-node";

NodeRuntime.runMain(Layer.launch(Server));
```

## Details

Require a `SIGTERM` listener whenever a service listens for `SIGINT`, and refuse `Effect.runFork`/`runPromise` of `Layer.launch(...)`: on `SIGTERM` it exits without running the Layer's finalizers, so use `NodeRuntime.runMain`/`BunRuntime.runMain`.
