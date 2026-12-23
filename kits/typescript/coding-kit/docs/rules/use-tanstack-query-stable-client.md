# use-tanstack-query-stable-client

Make the `QueryClient` once, not on every render.

**Severity:** 🟡 Medium · **Stack:** TanStack · **Runs:** React (prod)

## Why

The client holds the cache. A new one on each render starts empty and loads everything again.

## ❌ Bad

```tsx
function App() {
  const client = new QueryClient();
  return <QueryClientProvider client={client} />;
}
```

## ✅ Good

```tsx
function App() {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client} />;
}
```

## Details

Refuse `new QueryClient()` inside React component render bodies.
