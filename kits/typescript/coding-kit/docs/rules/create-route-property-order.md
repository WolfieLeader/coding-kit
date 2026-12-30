# create-route-property-order

Write the options of a TanStack route in the order they run.

**Severity:** ⚪ Low · **Stack:** TanStack · **Runs:** TanStack Start (prod)

## Why

TypeScript works out each option's types from the ones above it, so in the wrong order `loader` doesn't know what `beforeLoad` returned.

## ❌ Bad

```ts
export const Route = createFileRoute("/users")({
  loader: ({ context }) => context.users,
  beforeLoad: () => ({ users }),
});
```

## ✅ Good

```ts
export const Route = createFileRoute("/users")({
  validateSearch: zSearch,
  loaderDeps: ({ search }) => search,
  beforeLoad: () => ({ users }),
  loader: ({ context }) => context.users,
});
```

## Details

Enforce TanStack Router route option order (`validateSearch` -> `search` -> `loaderDeps` -> `context` -> `beforeLoad` -> `loader` -> `head`) without ESLint, for the `createFileRoute`, `createRoute` and `createRootRoute` of TanStack Router, also with the options in a const. `createRoute` of `@hono/zod-openapi` has an order of its own.
