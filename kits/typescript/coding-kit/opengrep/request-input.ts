// Cases for request-input.yaml, checked by `opengrep test`. Each line under a ruleid comment must be
// reported, and each line under an ok comment must not. This file is never compiled or published.
import fs from "node:fs";
import { existsSync, promises } from "node:fs";
import { promises as disk } from "node:fs";
import * as fsp from "node:fs/promises";
import { readFile } from "node:fs/promises";
import https, { request as send } from "node:https";
import path from "node:path";
import { format } from "node:util";

import { createServerFn } from "@tanstack/react-start";
import { HttpClient, HttpClientRequest } from "effect/http";
import { Hono } from "hono";
import openBrowser from "open";
import * as z from "zod";

import { startRun } from "./runs.ts";

const app = new Hono();
const InvoiceId = z.uuid();
const Title = z.string().min(1);
const FILES: Record<string, string> = { terms: "terms.html" };
const REGIONS: Record<string, string> = { eu: "https://eu.example.com/status" };
const ALLOWED_URLS = new Set(["https://hooks.example.com/a"]);
const seen = new Set<string>();

// The input reaches fetch through another function.
function proxy(target: string) {
  // ruleid: coding-kit.ssrf
  return fetch(target);
}
app.get("/proxy", (c) => proxy(c.req.query("url") ?? ""));

app.get("/body", async (c) => {
  const { url } = await c.req.json();
  // A base does not hold when the input is an absolute URL.
  // ruleid: coding-kit.ssrf
  return fetch(new URL(url, "https://api.example.com"));
});

app.get("/items/:id", (c) => {
  const id = c.req.param("id");
  // ok: coding-kit.ssrf
  void fetch(`https://api.example.com/items/${id}`);
  // ok: coding-kit.ssrf
  void fetch("https://api.example.com/items/" + id);
  // ok: coding-kit.ssrf
  void fetch(new URL(`/items/${id}`, "https://api.example.com"));
  // ok: coding-kit.ssrf
  void fetch(new URL(encodeURIComponent(id), "https://api.example.com/items/"));
  // `/${id}` with id `/evil.example` is `//evil.example`, another host.
  // ruleid: coding-kit.ssrf
  void fetch(new URL(`/${id}`, "https://api.example.com"));
  // ruleid: coding-kit.ssrf
  return fetch(`https://${id}/x`);
});

app.get("/checked", async (c) => {
  const target = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(target.hostname)) {
    return c.text("not allowed", 400);
  }
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/helper", (c) => {
  // ok: coding-kit.ssrf
  return fetch(safeUrl(c.req.query("u")));
});

app.get("/rate", (c) => {
  const url = new URL("https://rates.example.com/v1/latest");
  url.searchParams.set("base", c.req.query("base") ?? "EUR");
  // ok: coding-kit.ssrf
  void fetch(url);
  url.search = new URLSearchParams({ base: c.req.query("base") ?? "EUR" }).toString();
  // ok: coding-kit.ssrf
  void fetch(url);
  url.host = c.req.query("host") ?? "";
  // ruleid: coding-kit.ssrf
  void fetch(url);
  const own = new URL(c.req.query("u") ?? "");
  own.searchParams.set("base", "EUR");
  // ruleid: coding-kit.ssrf
  return fetch(own);
});

app.get("/socket", (c) => {
  // ruleid: coding-kit.ssrf
  return new WebSocket(c.req.header("x-upstream") ?? "");
});

// A web Request, as Next.js, Astro, Workers and node:http hand it over.
export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("u");
  // ruleid: coding-kit.ssrf
  void fetch(target ?? "");
  // The Host header is the caller's too.
  // ruleid: coding-kit.ssrf
  return fetch(`https://${request.headers.get("host")}/internal`);
}

// A response from a fixed origin is not request input.
export async function nextPage() {
  const response = await fetch("https://api.example.com/x");
  const body = await response.json();
  // ok: coding-kit.ssrf
  return fetch(body.next);
}

export const load = createServerFn({ method: "POST" })
  .inputValidator((input: { url: string }) => input)
  .handler(async ({ data }) => {
    // ruleid: coding-kit.ssrf
    return fetch(data.url);
  });

export const longLoad = createServerFn({ method: "POST" }).handler(async ({ data }) => {
  // ruleid: coding-kit.ssrf
  const response = await fetch(data.url);
  return await response.text();
});

export const contextLoad = createServerFn({ method: "POST" }).handler(async (ctx) => {
  const { url } = ctx.data;
  // ruleid: coding-kit.ssrf
  const response = await fetch(url);
  return await response.text();
});

export const nestedLoad = createServerFn({ method: "POST" }).handler(async ({ data: { url } }) => {
  // ruleid: coding-kit.ssrf
  const response = await fetch(url);
  return await response.text();
});

export const typedLoad = createServerFn({ method: "POST" })
  .inputValidator((input: { url: string }) => input)
  .handler(async ({ data }: { data: { url: string } }) => {
    // ruleid: coding-kit.ssrf
    return fetch(data.url);
  });

export const contextLoad = createServerFn().handler(async (ctx: { data: { url: string } }) => {
  // ruleid: coding-kit.ssrf
  return fetch(ctx.data.url);
});

// Another library's `handler` is not a server function.
export const job = queue.handler(async ({ data }: { data: { url: string } }) => {
  // ok: coding-kit.ssrf
  return fetch(data.url);
});

export const effectHandlers = (handlers: Handlers) =>
  handlers
    .handle("forward", ({ payload }) =>
      // ruleid: coding-kit.ssrf
      HttpClient.get(payload.url),
    )
    .handle("forwardQuery", (args) =>
      // ruleid: coding-kit.ssrf
      HttpClientRequest.post(args.query.url),
    )
    .handle("forwardClient", ({ params }: { params: { url: string } }) =>
      // ruleid: coding-kit.ssrf
      client.get(params.url),
    )
    .handle("fixed", ({ params }) =>
      // ok: coding-kit.ssrf
      HttpClientRequest.get(`https://api.example.com/items/${params.id}`),
    );

export const longHandlers = (handlers: Handlers) =>
  handlers
    .handle("read", ({ query }) => {
      const { url } = query;
      // ruleid: coding-kit.ssrf
      const response = client.get(url);
      return response;
    })
    .handle("args", (args) => {
      const { url } = args.payload;
      // ruleid: coding-kit.ssrf
      const response = client.get(url);
      return response;
    });

app.get("/node", (c) => {
  const url = c.req.query("url") ?? "";
  // ruleid: coding-kit.ssrf
  void globalThis.fetch(url);
  // ruleid: coding-kit.ssrf
  https.get(url);
  // ruleid: coding-kit.ssrf
  https.request(url, { method: "POST" });
  // ruleid: coding-kit.ssrf
  send(url);
  // ok: coding-kit.ssrf
  https.get(`https://api.example.com/items/${url}`);
  // ok: coding-kit.ssrf
  https.createServer((req, res) => res.end(req.url)).listen(8080);
  // ok: coding-kit.ssrf
  return c.text(cache.get(url));
});

app.get("/checked-text", async (c) => {
  const target = c.req.query("u") ?? "";
  if (!ALLOWED_HOSTS.has(new URL(target).hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/files", async (c) => {
  const name = c.req.query("name") ?? "";
  // path.join keeps `../`.
  // ruleid: coding-kit.path-traversal
  await readFile(path.join("/srv/files", name));
  // ok: coding-kit.path-traversal
  await readFile(path.join("/srv/files", path.basename(name)));
  // ruleid: coding-kit.path-traversal
  fs.createReadStream(`/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await fsp.stat(`/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await fs.promises.unlink(`/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  void Bun.file(`/srv/files/${name}`);
  // An existence check is how code checks a path before it uses it.
  // ok: coding-kit.path-traversal
  void existsSync(`/srv/files/${name}`);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(resolveInside("/srv/files", name)));
});

app.get("/download", async (c) => {
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(path.join("/srv/files", c.req.query("name") ?? "")));
});

app.get("/checked-file", async (c) => {
  const file = path.resolve("/srv/files", c.req.query("f") ?? "");
  if (!file.startsWith("/srv/files/")) {
    return c.text("not found", 404);
  }
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/checked-root", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/checked-text", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(`${ROOT}/`)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/checked-relative", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// `../files-private/keys` ends in `/srv/files-private/keys`, which starts with `/srv/files` too.
app.get("/half-checked", async (c) => {
  const file = path.join("/srv/files", c.req.query("f") ?? "");
  if (!file.startsWith("/srv/files")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/half-checked-root", async (c) => {
  const file = path.join(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT)) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/dot", async (c) => {
  const name = c.req.query("f") ?? "";
  if (name.startsWith(".")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${name}`));
});

app.get("/promises", async (c) => {
  const file = `/srv/files/${c.req.query("f")}`;
  // ruleid: coding-kit.path-traversal
  await disk.readFile(file);
  // ruleid: coding-kit.path-traversal
  return c.body(await promises.readFile(file));
});

app.get("/open", (c) => {
  // Only node:fs functions read files: this `open` starts a browser.
  // ok: coding-kit.path-traversal
  void openBrowser(c.req.query("p") ?? "");
  // ok: coding-kit.path-traversal
  return c.text(String(window.open(c.req.query("p") ?? "")));
});

// Input that a check has narrowed to texts with no `/` and no `..`.
app.get("/narrowed/:id", async (c) => {
  const id = c.req.param("id");
  // ok: coding-kit.path-traversal
  await readFile(`/srv/files/${Number.parseInt(id, 10)}.pdf`);
  // ok: coding-kit.path-traversal
  await readFile(`/srv/files/${z.uuid().parse(id)}.pdf`);
  // ok: coding-kit.path-traversal
  await readFile(`/srv/files/${z.string().uuid().parse(id)}.pdf`);
  // ok: coding-kit.path-traversal
  await readFile(`/srv/files/logo-${z.enum(["small", "large"]).parse(id)}.png`);
  // ok: coding-kit.path-traversal
  await readFile(`/srv/files/${InvoiceId.parse(id)}.pdf`);
  // ok: coding-kit.path-traversal
  await readFile(path.join("/srv/files", FILES[id]));
  // Any text passes these.
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${z.string().parse(id)}.pdf`);
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${z.uuid().or(z.string()).parse(id)}.pdf`);
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${Title.parse(id)}.pdf`);
  const body = await c.req.json();
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(path.join("/srv/files", body["file"])));
});

app.get("/resolved/:name", async (c) => {
  // ok: coding-kit.path-traversal
  return c.body(await readFile(await resolveInside("/srv/files", c.req.param("name"))));
});

app.get("/slug/:slug", async (c) => {
  const slug = c.req.param("slug");
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return c.notFound();
  // ok: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${slug}.html`));
});

app.get("/image/:name", async (c) => {
  const name = c.req.param("name");
  if (!/^[\w-]+\.(?:png|jpg)$/.test(name)) return c.notFound();
  // ok: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${name}`));
});

app.get("/noted-slug/:slug", async (c) => {
  const slug = c.req.param("slug");
  if (!/^[a-z0-9-]+$/.test(slug)) console.warn("odd slug");
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${slug}.html`));
});

app.get("/some-slug/:slug", async (c) => {
  const slug = c.req.param("slug");
  if (!/[a-z0-9-]{1,64}/.test(slug)) return c.notFound();
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${slug}.html`));
});

app.get("/dotted/:name", async (c) => {
  const name = c.req.param("name");
  if (!/^[\w./-]+$/.test(name)) return c.notFound();
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${name}`));
});

app.get("/either/:name", async (c) => {
  const name = c.req.param("name");
  if (!/^a|b$/.test(name)) return c.notFound();
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(`/srv/files/${name}`));
});

app.get("/listed", async (c) => {
  const url = c.req.query("url") ?? "";
  if (!ALLOWED_URLS.has(url)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/region/:region", async (c) => {
  const url = REGIONS[c.req.param("region")];
  if (url === undefined) return c.notFound();
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/in-list", async (c) => {
  const url = c.req.query("url") ?? "";
  if (ALLOWED_URLS.has(url)) {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

// A cache and a list of what was seen say nothing about where the URL goes.
app.get("/cached", async (c) => {
  const url = c.req.query("url") ?? "";
  if (!cache.has(url)) {
    // ruleid: coding-kit.ssrf
    const response = await fetch(url);
    cache.set(url, await response.text());
  }
  return c.text(cache.get(url) ?? "");
});

app.get("/seen", async (c) => {
  const url = c.req.query("url") ?? "";
  if (seen.has(url)) return c.text("seen", 409);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

declare const ALLOWED_HOSTS: Set<string>;
declare const ROOT: string;
declare const cache: Map<string, string>;
declare const client: { get(url: string): unknown };
declare const queue: { handler(f: (job: { data: { url: string } }) => unknown): unknown };
declare const Bun: { file(path: string): unknown };
declare function safeUrl(input: string | undefined): string;
declare function resolveInside(root: string, input: string): string;
type Handlers = {
  handle(
    name: string,
    f: (args: { params: { id: string; url: string }; query: { url: string }; payload: { url: string } }) => unknown,
  ): Handlers;
};

app.get("/assigned-host", (c) => {
  const url = new URL("https://rates.example.com/v1/latest");
  const host = c.req.query("host") ?? "";
  Object.assign(url, { host });
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/assigned-hostname", (c) => {
  const url = new URL("https://rates.example.com/v1/latest");
  Object.assign(url, { protocol: "https:", hostname: c.req.query("host") });
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/assigned-body", async (c) => {
  const url = new URL("https://rates.example.com/v1/latest");
  const parts = await c.req.json();
  Object.assign(url, parts);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/assigned-path", (c) => {
  const url = new URL("https://rates.example.com/v1/latest");
  Object.assign(url, { pathname: c.req.query("path"), search: c.req.query("search") });
  // ok: coding-kit.ssrf
  return fetch(url);
});

// One refused host leaves every other one: `localhost`, `10.0.0.1` and `[::ffff:a9fe:a9fe]`, which is the same address.
app.get("/one-refused", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "169.254.169.254") return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/two-refused", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "169.254.169.254" || url.hostname === "localhost") {
    return c.text("not allowed", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/refused-throws", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.host === "169.254.169.254") {
    throw new Error("not allowed");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/refused-around", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "169.254.169.254") {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/refused-text", (c) => {
  const target = c.req.query("u") ?? "";
  if (new URL(target).hostname === "169.254.169.254") return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(target);
});

app.get("/one-allowed", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "hooks.example.com") return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/one-allowed-around", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "hooks.example.com") {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/refused-and-allowed", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "old.example.com") return c.text("gone", 410);
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-else", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    return c.text("not allowed", 400);
  } else {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/one-allowed-else", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.origin !== PARTNER) {
    return c.text("not allowed", 400);
  } else {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/own-domain", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.protocol !== "https:" || !url.hostname.endsWith(".example.com")) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/checked-around", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (isAllowedHost(url.hostname)) {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/allowed-text", (c) => {
  const target = c.req.query("u") ?? "";
  if (new URL(target).hostname !== "hooks.example.com") return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/refused-else", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "169.254.169.254") {
    return c.text("not allowed", 400);
  } else {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/refused-text-else", (c) => {
  const target = c.req.query("u") ?? "";
  if ("169.254.169.254" === new URL(target).hostname) {
    return c.text("not allowed", 400);
  } else {
    // ruleid: coding-kit.ssrf
    return fetch(target);
  }
});

app.get("/refused-loose", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname == "169.254.169.254") return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/refused-table", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname in REFUSED) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/refused-around-not", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!(url.hostname === "169.254.169.254")) {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/refused-around-yoda", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if ("169.254.169.254" != url.hostname) {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/one-allowed-not", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!(url.hostname === "a.example.com")) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/two-allowed-not", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!(url.hostname === "a.example.com" || url.hostname === "b.example.com")) {
    return c.text("not allowed", 400);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/one-allowed-loose", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname != "a.example.com") return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/one-allowed-yoda", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if ("a.example.com" !== url.hostname) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-table", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!(url.hostname in HOSTS)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-table-around", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname in HOSTS) {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/one-allowed-throws-else", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "a.example.com") {
    throw new Error("not allowed");
  } else {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/one-allowed-yoda-else", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if ("a.example.com" != url.hostname) {
    throw new Error("not allowed");
  } else {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/one-allowed-then", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if ("a.example.com" === url.hostname) {
    // ok: coding-kit.ssrf
    return fetch(url);
  } else {
    return c.text("not allowed", 400);
  }
});

app.get("/one-allowed-else-if", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "old.example.com") {
    return c.text("gone", 410);
  } else if (url.hostname === "a.example.com") {
    // ok: coding-kit.ssrf
    return fetch(url);
  } else {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/allowed-lookup", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!HOSTS[url.hostname]) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-text-yoda", (c) => {
  const target = c.req.query("u") ?? "";
  if ("a.example.com" !== new URL(target).hostname) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/allowed-text-table", (c) => {
  const target = c.req.query("u") ?? "";
  if (!(new URL(target).hostname in HOSTS)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/allowed-text-else", (c) => {
  const target = c.req.query("u") ?? "";
  if (new URL(target).hostname !== "a.example.com") {
    throw new Error("not allowed");
  } else {
    // ok: coding-kit.ssrf
    return fetch(target);
  }
});

declare const HOSTS: Record<string, true>;
declare const REFUSED: Record<string, true>;
declare const db: Database;
declare const pool: Pool;
declare const COLUMNS: Set<string>;
declare const ORDERS: Record<string, string>;

// The query is built in another function, and its text holds what the user sent.
function orderById(id: string) {
  return "SELECT * FROM orders WHERE id = '" + id + "'";
}
app.get("/orders/:id", async (c) => {
  // ruleid: coding-kit.sql-injection
  const { rows } = await pool.query(orderById(c.req.param("id")));
  return c.json(rows);
});

function sortedUsers(col: string) {
  // ruleid: coding-kit.sql-injection
  return db.execute(sql.raw(`SELECT id, name FROM users ORDER BY ${col}`));
}
app.get("/users", async (c) => c.json(await sortedUsers(c.req.query("sort") ?? "id")));

app.get("/sql", async (c) => {
  const name = c.req.query("name") ?? "";
  const text = `SELECT id FROM users WHERE name = '${name}'`;
  // ruleid: coding-kit.sql-injection
  await pool.query(text);
  // ruleid: coding-kit.sql-injection
  await pool.query({ text, values: [] });
  // ruleid: coding-kit.sql-injection
  await db.query("SELECT id FROM users WHERE name = '" + name + "' AND active = $1", [true]);
  // ruleid: coding-kit.sql-injection
  await db.prepare(text).all();
  // ruleid: coding-kit.sql-injection
  await sql.unsafe(text);
  // ruleid: coding-kit.sql-injection
  await prisma.$queryRawUnsafe(text);
  // ruleid: coding-kit.sql-injection
  await this.db.execute(text);
  // ruleid: coding-kit.sql-injection
  await c.env.DB.prepare(text).first();
  // The value goes beside the text, so it can't change the query.
  // ok: coding-kit.sql-injection
  await pool.query("SELECT id FROM users WHERE name = $1", [name]);
  // ok: coding-kit.sql-injection
  await pool.query({ text: "SELECT id FROM users WHERE name = $1", values: [name] });
  // ok: coding-kit.sql-injection
  await db.execute(sql`SELECT id FROM users WHERE name = ${name}`);
  // ok: coding-kit.sql-injection
  await sql.unsafe("SELECT id FROM users WHERE name = $1", [name]);
  // ok: coding-kit.sql-injection
  await db.prepare("SELECT id FROM users WHERE name = ?").bind(name).all();
  // ok: coding-kit.sql-injection
  await db.execute(sql`SELECT id FROM users ORDER BY ${sql.identifier(name)}`);
  // These return a bound query, and `sql.raw(…)` in one is reported there.
  // ok: coding-kit.sql-injection
  await tx.execute(auditInsert(c, { target: name }));
  // ok: coding-kit.sql-injection
  await tx.execute(db.insert(audits).values({ target: name }));
  // ok: coding-kit.sql-injection
  await db.execute(db.select().from(users).where(eq(users.name, name)));
  // An HTTP request of Effect.
  // ok: coding-kit.sql-injection
  await client.execute(HttpClientRequest.post("https://api.example.com/search")(name));
  // Not a database.
  // ok: coding-kit.sql-injection
  await search.query(name);
  // ok: coding-kit.sql-injection
  await job.execute(name);
  // ok: coding-kit.sql-injection
  return c.json(await client.query({ query: SEARCH, variables: { name } }));
});

function auditInsert(c: Context, { target }: { target: string }) {
  return sql`INSERT INTO audits (actor, target) VALUES (${c.get("user")}, ${target})`;
}

const orderQuery = (id: string) => ({ text: "SELECT id FROM orders WHERE id = $1", values: [id] });
app.get("/bound/:id", async (c) => {
  // ok: coding-kit.sql-injection
  const { rows } = await pool.query(orderQuery(c.req.param("id")));
  return c.json(rows);
});

app.get("/sorted", async (c) => {
  const sort = c.req.query("sort") ?? "id";
  // ok: coding-kit.sql-injection
  await db.query(`SELECT id FROM orders ORDER BY ${ORDERS[sort] ?? "id"}`);
  // ok: coding-kit.sql-injection
  await db.query(`SELECT id FROM orders LIMIT ${Number(c.req.query("limit"))}`);
  // ok: coding-kit.sql-injection
  await db.query(`SELECT id FROM orders ORDER BY id ${c.req.query("dir") === "desc" ? "DESC" : "ASC"}`);
  if (!COLUMNS.has(sort)) {
    return c.text("unknown column", 400);
  }
  // ok: coding-kit.sql-injection
  const { rows } = await db.query(`SELECT id FROM orders ORDER BY ${sort}`);
  return c.json(rows);
});

export const findOrder = createServerFn({ method: "POST" }).handler(async ({ data }) => {
  // ruleid: coding-kit.sql-injection
  const { rows } = await pool.query(orderById(data.id));
  return rows;
});

// A tag binds a value, and not the text that `sql.raw` puts in it.
app.get("/raw-in-tag", async (c) => {
  const sort = c.req.query("sort") ?? "id";
  // ruleid: coding-kit.sql-injection
  return c.json(await db.execute(sql`SELECT id FROM users ORDER BY ${sql.raw(sort)}`));
});

function sortedBy(col: string) {
  // ruleid: coding-kit.sql-injection
  return sql`SELECT id FROM users ORDER BY ${sql.raw(col)}`;
}
app.get("/raw-in-builder", async (c) => c.json(await db.execute(sortedBy(c.req.query("sort") ?? "id"))));

function rawSorted(col: string) {
  // ruleid: coding-kit.sql-injection
  return sql.raw(`SELECT id FROM users ORDER BY ${col}`);
}
// And where that text runs.
// ruleid: coding-kit.sql-injection
app.get("/raw-builder", async (c) => c.json(await db.execute(rawSorted(c.req.query("sort") ?? "id"))));

function named(name: string) {
  // ok: coding-kit.sql-injection
  return sql`SELECT id FROM users WHERE name = ${name}`;
}
app.get("/bound-in-builder", async (c) => {
  // ok: coding-kit.sql-injection
  return c.json(await db.execute(named(c.req.query("name") ?? "")));
});

app.get("/tag-in-tag", async (c) => {
  const where = sql`name = ${c.req.query("name")}`;
  // ok: coding-kit.sql-injection
  return c.json(await db.execute(sql`SELECT id FROM users WHERE ${where}`));
});

// How many values there are, and not what is in them.
app.post("/many", async (c) => {
  const ids = await c.req.json();
  const numbered = ids.map((_, i) => "$" + (i + 1)).join(", ");
  // ok: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE id IN (${numbered})`, ids);
  const templated = ids.map((_id: string, index: number) => `$${index + 1}`).join(", ");
  // ok: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE id IN (${templated})`, ids);
  const marks = ids.map(() => "?").join(", ");
  // ok: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE id IN (${marks})`, ids);
  const made = Array.from({ length: ids.length }, (_, i) => `$${i + 1}`).join(", ");
  // ok: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE id IN (${made})`, ids);
  const vals = [...ids, "10"];
  // ok: coding-kit.sql-injection
  return c.json(await pool.query(`SELECT id FROM users WHERE id = $1 LIMIT $${vals.length}`, vals));
});

app.post("/many-quoted", async (c) => {
  const ids = await c.req.json();
  const quoted = ids.map((id) => `'${id}'`).join(", ");
  // ruleid: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE id IN (${quoted})`);
  // The position leads back to the value.
  const looked = ids.map((_, i) => "'" + ids[i] + "'").join(", ");
  // ruleid: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE id IN (${looked})`);
  const closed = ids.map(() => `'${c.req.query("name")}'`).join(", ");
  // ruleid: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE name IN (${closed})`);
  // Here `i` is the value.
  const named = ids.map((i) => "'" + i + "'").join(", ");
  // ruleid: coding-kit.sql-injection
  return c.json(await pool.query(`SELECT id FROM users WHERE id IN (${named})`));
});

// `execute` takes a text as well as a bound query, and a call can return either.
const makeQuery = (id: string) => `SELECT id FROM orders WHERE id = '${id}'`;
app.get("/made/:id", async (c) => {
  const id = c.req.param("id");
  // ruleid: coding-kit.sql-injection
  await db.execute(makeQuery(id));
  // ruleid: coding-kit.sql-injection
  await db.execute(`SELECT id FROM orders WHERE id = '${id}'`.trim());
  // ruleid: coding-kit.sql-injection
  await db.execute(String(`SELECT id FROM orders WHERE id = '${id}'`));
  // A package's function that makes a text.
  // ruleid: coding-kit.sql-injection
  await db.execute(format("SELECT id FROM orders WHERE id = '%s'", id));
  // One of this project's other files makes it, most often with a tag. This file can't tell.
  // ok: coding-kit.sql-injection
  await db.execute(startRun(id));
  // The builder binds what it is given, and not the text of a raw part.
  // ruleid: coding-kit.sql-injection
  return c.json(await db.execute(db.select().from(orders).where(sql.raw(id))));
});

// A URL parser reads `\` as `/`: `/\evil.example` is `//evil.example`. It also drops a tab.
app.get("/backslash", async (c) => {
  const host = c.req.query("host") ?? "";
  // ruleid: coding-kit.ssrf
  await fetch(new URL(`/\\${host}/latest/meta-data/`, "https://api.example.com"));
  // ruleid: coding-kit.ssrf
  await fetch(new URL("/\\" + host, "https://api.example.com"));
  // ruleid: coding-kit.ssrf
  await fetch(new URL(`/\t/${host}`, "https://api.example.com"));
  // ok: coding-kit.ssrf
  return fetch(new URL(`/hosts/${host}/status`, "https://api.example.com"));
});

// A list of refused hosts leaves every other one.
app.get("/denylist", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (BLOCKED.has(url.hostname)) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/denylist-around", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!BLOCKED.has(url.hostname)) {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/denylist-text", (c) => {
  const target = c.req.query("u") ?? "";
  if (BLOCKED.has(new URL(target).hostname)) throw new Error("not allowed");
  // ruleid: coding-kit.ssrf
  return fetch(target);
});

app.get("/refused-by-name", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (isPrivateHost(url.hostname)) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/refused-start", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname.startsWith("10.")) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// `evilexample.com` ends in `example.com`, and `api.example.com.evil.example` starts with `api.example.com`.
app.get("/end-with-no-dot", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!url.hostname.endsWith("example.com")) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/end-with-no-dot-text", (c) => {
  const target = c.req.query("u") ?? "";
  if (!new URL(target).hostname.endsWith("example.com")) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(target);
});

app.get("/start-alone", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!url.origin.startsWith("https://api.example.com")) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/somewhere-in-it", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!url.hostname.includes("example.com")) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/loose-pattern", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!/example\.com$/.test(url.hostname)) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// A question about the host that no answer depends on.
app.get("/asked-something-else", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!isResolvable(url.hostname)) return c.text("no such host", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// The request goes on after a warning.
app.get("/warned", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "api.example.com") {
    console.warn("odd host", url.hostname);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/warned-list", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) console.warn("odd host");
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/warned-text", (c) => {
  const target = c.req.query("u") ?? "";
  if (!ALLOWED_HOSTS.has(new URL(target).hostname)) {
    console.warn("odd host");
  }
  // ruleid: coding-kit.ssrf
  return fetch(target);
});

app.get("/allowed-throws", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-array", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.protocol !== "https:" || !["a.example.com", "b.example.com"].includes(url.host)) {
    console.warn("refused");
    return c.text("not allowed", 400);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-and-https", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname)) {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/allowed-by-name", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!isAllowedHost(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/refused-by-its-opposite", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!isDisallowedHost(url.hostname)) {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/allowed-pattern", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!/^(?:api|files)\.example\.com$/.test(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/own-domain-text", (c) => {
  const target = c.req.query("u") ?? "";
  if (!new URL(target).hostname.endsWith(".example.com")) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/own-domains", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!DOMAINS.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) {
    return c.text("not allowed", 400);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/loose-domains", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!DOMAINS.some((domain) => url.hostname.endsWith(domain))) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.post("/allowed-of-many", async (c) => {
  const body = await c.req.json();
  for (const text of body.urls) {
    const url = new URL(text);
    if (!ALLOWED_HOSTS.has(url.hostname)) continue;
    // ok: coding-kit.ssrf
    await fetch(url);
  }
  return c.body(null, 204);
});
