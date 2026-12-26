# throw-route-answers

Throw or return what `redirect()` and `notFound()` give you.

**Severity:** 🟠 High · **Stack:** TanStack, Next.js · **Runs:** TanStack Start, Next.js (prod)

## Why

They only make an answer. When nothing throws or returns it, the page goes on as if nothing happened. In a `try`, your own `catch` can also swallow it.

## ❌ Bad

TanStack

```ts
import { redirect } from "@tanstack/react-router";

function load() {
  redirect({ to: "/login" });
}
```

Next.js throws for you, and here the `catch` takes it.

```ts
import { redirect } from "next/navigation";

async function save() {
  try {
    await store();
    redirect("/done");
  } catch (error) {
    return { error: "failed" };
  }
}
```

## ✅ Good

```ts
import { redirect } from "@tanstack/react-router";

function load() {
  throw redirect({ to: "/login" });
}
```

```ts
import { redirect } from "next/navigation";

async function save() {
  try {
    await store();
  } catch (error) {
    return { error: "failed" };
  }
  redirect("/done");
}
```

## Details

Catch discarded TanStack `notFound()` / `redirect()` calls, and TanStack or `next/navigation` route answers (`redirect`, `permanentRedirect`, `notFound`, `forbidden`, `unauthorized`) thrown into a `catch` that neither rethrows nor calls `unstable_rethrow` (opt-in `{ requireThrow: true }` enforces `throw` over `return`).

`packages: ["./router.ts"]` and `functions: ["leave"]` name a wrapper of your own. Each replaces its default: the packages of TanStack Router, and `redirect` and `notFound`.
