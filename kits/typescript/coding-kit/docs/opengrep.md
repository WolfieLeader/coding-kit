# Opengrep rules

The two rules in [`request-input.yaml`](../opengrep/request-input.yaml). They follow what a user sends through functions and files, to the call that misuses it. An Oxlint rule can't, because it reads one file at a time.

Each example is a case that `opengrep test` runs. The [README](../README.md#opengrep-taint-rules-) says how to run them, and what counts as input.

## coding-kit.ssrf

When the user picks the address, your server opens it from inside your network. `http://169.254.169.254/` then gives them the keys of your cloud account.

❌ The address goes through a function, and is still the user's:

```ts
function proxy(target: string) {
  return fetch(target);
}
app.get("/proxy", (c) => proxy(c.req.query("url") ?? ""));
```

✅ Check the host against a list:

```ts
app.get("/checked", async (c) => {
  const target = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(target.hostname)) {
    return c.text("not allowed", 400);
  }
  return fetch(target);
});
```

## coding-kit.path-traversal

`path.join` keeps `../`, so the name `../../etc/passwd` leaves the folder.

❌ The user picks any file on the server:

```ts
app.get("/download", async (c) => {
  return c.body(await readFile(path.join("/srv/files", c.req.query("name") ?? "")));
});
```

✅ Resolve the path, then check that it is still in the folder:

```ts
app.get("/checked-file", async (c) => {
  const file = path.resolve("/srv/files", c.req.query("f") ?? "");
  if (!file.startsWith("/srv/files/")) {
    return c.text("not found", 404);
  }
  return c.body(await readFile(file));
});
```
