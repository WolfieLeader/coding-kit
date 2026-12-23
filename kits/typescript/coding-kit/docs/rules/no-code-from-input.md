# no-code-from-input

Never run or load what a request sends.

**Severity:** 🔴 Critical · **Stack:** Security, Services · **Runs:** Prod only

## Why

Text that runs as code can do all that the server can: read its secrets, its files and its database. `node:vm` does not help. Node says itself that it "is not a security mechanism".

## ❌ Bad

```ts
import vm from "node:vm";

const total = vm.runInNewContext(c.req.query("expr") ?? "");
```

The request picks the file that is loaded.

```ts
const plugin = await import(`./plugins/${c.req.query("name")}`);
```

An XML file can name a file of the server, such as `/etc/passwd`, and this puts its text in.

```ts
import { parseXml } from "libxmljs2";

const order = parseXml(body, { noent: true });
```

## ✅ Good

```ts
const PLUGINS = { csv: () => import("./plugins/csv.ts"), pdf: () => import("./plugins/pdf.ts") };

const load = PLUGINS[c.req.query("name")];
```

```ts
import { parseXml } from "libxmljs2";

const order = parseXml(body);
```

## Details

Reports a value of the request in `node:vm`, in a `Worker` with `eval: true`, in `import()` and `require()`, and in `v8.deserialize` or `node-serialize`, whose data can name code or crash the reader. Also `noent: true` and `replaceEntities: true` for an XML parser, and `insecureHTTPParser: true`, which reads requests in another way than the proxy in front does (request smuggling). A name that was checked against a list passes. So does code that comes from the program itself: a tool that runs its own scripts is not what this rule is about. `eval` and `new Function` have rules of their own in Oxlint.
