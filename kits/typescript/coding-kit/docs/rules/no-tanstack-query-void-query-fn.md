# no-tanstack-query-void-query-fn

Return something from `queryFn`.

**Severity:** 🟡 Medium · **Stack:** TanStack · **Runs:** React (prod)

## Why

TanStack Query treats `undefined` as a failure. Return `null` when there is no data.

## ❌ Bad

```ts
useQuery({
  queryKey: ["users"],
  queryFn: () => {
    loadUsers();
  },
});
```

## ✅ Good

```ts
useQuery({
  queryKey: ["users"],
  queryFn: () => loadUsers(),
});
```

## Details

Refuse a TanStack Query `queryFn` that gives `undefined` on some path: `if (!id) return;`, or an `if` that throws and then no `return` after it. It reads the function by its name too (`queryFn: loadUsers`), in every call that takes one: `useQueries`, `fetchQuery`, `prefetchQuery`, `ensureQueryData` and the others.
