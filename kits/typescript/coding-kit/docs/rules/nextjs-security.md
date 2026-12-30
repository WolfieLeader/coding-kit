# nextjs-security

Catches Next.js settings and calls that leak data or fail only in production.

**Severity:** 🟠 High · **Stack:** Next.js · **Runs:** Next.js (prod)

## Why

`cookies()` inside `"use cache"` passes the build and fails for a visitor. `NextResponse.next({ headers })` sends the request's cookies back to the browser. `"null"` as an allowed origin lets any site call your Server Actions.

## ❌ Bad

```ts
import { cookies } from "next/headers";

async function loadCart() {
  "use cache";
  return (await cookies()).get("cart");
}
```

```ts
import { NextResponse } from "next/server";

export function proxy(request: Request) {
  return NextResponse.next({ headers: request.headers });
}
```

```ts
// next.config.js
module.exports = { experimental: { serverActions: { allowedOrigins: ["null"] } } };
```

```ts
export const runtime = "edge";
```

## ✅ Good

```ts
import { cookies } from "next/headers";

async function loadCart(id: string) {
  "use cache";
  return db.cart(id);
}

export async function Cart() {
  return loadCart((await cookies()).get("cart").value);
}
```

```ts
import { NextResponse } from "next/server";

export function proxy(request: Request) {
  return NextResponse.next({ request: { headers: request.headers } });
}
```

## Details

Refuse `cookies()`, `headers()` or `connection()` inside a `"use cache"` function (only `connection()` under `"use cache: private"`) and `searchParams` read by a cached page, also in a helper of the same file that a cached function calls, `NextResponse.next({ headers })` unless every header is written out in the code and none is `content-type`, `export const runtime = "edge"`, and in `next.config.*`: `"null"` in `serverActions.allowedOrigins`, inline SVG pass-through with a policy that lets scripts run (`sandbox allow-scripts`, or a `script-src` with more than `'none'`), `images.dangerouslyAllowLocalIP: true`, which lets `/_next/image` read private addresses, and a literal `exposeTestingApiInProductionBuild: true`.
