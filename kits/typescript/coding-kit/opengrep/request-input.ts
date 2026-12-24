// Cases for request-input.yaml, checked by `opengrep test`. Each line under a ruleid comment must be
// reported, and each line under an ok comment must not. This file is never compiled or published.
import fs from "node:fs";
import * as fsp from "node:fs/promises";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import openBrowser from "open";
import { createServerFn } from "@tanstack/react-start";
import { HttpClient, HttpClientRequest } from "effect/http";
import { Hono } from "hono";

const app = new Hono();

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

app.get("/open", (c) => {
  // Only node:fs functions read files: this `open` starts a browser.
  // ok: coding-kit.path-traversal
  void openBrowser(c.req.query("p") ?? "");
  // ok: coding-kit.path-traversal
  return c.text(String(window.open(c.req.query("p") ?? "")));
});

declare const ALLOWED_HOSTS: Set<string>;
declare const client: { get(url: string): unknown };
declare const queue: { handler(f: (job: { data: { url: string } }) => unknown): unknown };
declare const Bun: { file(path: string): unknown };
declare function safeUrl(input: string | undefined): string;
declare function resolveInside(root: string, input: string): string;
type Handlers = {
  handle(name: string, f: (args: { params: { id: string; url: string }; query: { url: string }; payload: { url: string } }) => unknown): Handlers;
};
