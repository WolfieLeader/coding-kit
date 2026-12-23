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

Refuse TanStack Query `queryFn` callbacks returning `undefined`.
