# Opengrep rules

The three rules in [`request-input.yaml`](../opengrep/request-input.yaml). They follow what a user sends through functions and files, to the call that misuses it. An Oxlint rule can't, because it reads one file at a time.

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

✅ Check the host against a list. To refuse one address (`if (url.hostname === "169.254.169.254")`) is no check: a thousand others are left, after it and in its `else`. `if (url.hostname !== HOST)` names the one that you allow.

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

## coding-kit.sql-injection

A value that is part of the text of a query can end that text and add its own. `' OR 1=1 --` then reads every row.

❌ The query is built in another function, with the value in it:

```ts
function orderById(id: string) {
  return "SELECT * FROM orders WHERE id = '" + id + "'";
}
app.get("/orders/:id", async (c) => {
  const { rows } = await pool.query(orderById(c.req.param("id")));
  return c.json(rows);
});
```

✅ Send the value beside the text:

```ts
const orderQuery = (id: string) => ({ text: "SELECT id FROM orders WHERE id = $1", values: [id] });
app.get("/bound/:id", async (c) => {
  const { rows } = await pool.query(orderQuery(c.req.param("id")));
  return c.json(rows);
});
```

A column or a direction can't go beside the text: take it from a list you wrote (`ORDERS[sort] ?? "id"`), or check it with `COLUMNS.has(sort)`. A tag such as Drizzle's `` sql`…` `` sends its values beside the text, and `sql.raw(…)` doesn't, also inside such a tag. Placeholders for a list say how many values there are, and pass: `` ids.map((_, i) => `$${i + 1}`) ``, `ids.map(() => "?")` and `ids.length`. `db.execute(build(input))` is reported when `build` puts the value in the text, and passes when it returns a bound query, as `orderQuery` does above. One gap: a helper in another file is only read with `--enable-interfile`.
