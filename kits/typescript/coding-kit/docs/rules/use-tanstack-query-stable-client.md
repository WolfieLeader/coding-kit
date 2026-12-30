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

Refuse `new QueryClient()` of `@tanstack/react-query` or `@tanstack/query-core` in the render of a component or a hook of your own (`useClient`). `useState(new QueryClient())` and `useRef(new QueryClient())` make one on every render too and throw it away, and React may drop what `useMemo` keeps, so only `useState(() => new QueryClient())` and `ref.current ??= new QueryClient()` pass. So does one in an event handler. An `async` component passes: it runs on the server once per request, where a client of its own keeps one user's data from another.
