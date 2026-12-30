// Cases for request-input.yaml about the words of a check, and about what a URL may become after it. Opengrep gives a
// rule 5 seconds for each file, so the cases are in a few files.
import { readFile } from "node:fs/promises";
import path from "node:path";

// The folder itself, written in other ways.
app.get("/not-resolved-folder", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file !== path.resolve(ROOT) && !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/not-written-folder", async (c) => {
  const file = path.resolve("/srv/files", c.req.query("f") ?? "");
  if (file !== "/srv/files" && !file.startsWith("/srv/files/")) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/written-folder-around", async (c) => {
  const file = path.resolve("/srv/files", c.req.query("f") ?? "");
  if ("/srv/files" === file || file.startsWith("/srv/files/")) {
    // ok: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
  return c.text("not found", 404);
});

app.get("/relative-not-empty", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (inside !== "" && (inside.startsWith("..") || path.isAbsolute(inside))) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// A `startsWith` of another text stands before the one about the folder.
app.get("/private-or-outside", async (c) => {
  const name = c.req.query("f") ?? "";
  const file = path.resolve(ROOT, name);
  if (name.startsWith("private/") || !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/api-or-outside", async (c) => {
  const { pathname } = new URL(c.req.url);
  const file = path.resolve(ROOT, `.${pathname}`);
  if (pathname.startsWith("/api/") || !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/private-or-relative", async (c) => {
  const name = c.req.query("f") ?? "";
  const file = path.resolve(ROOT, name);
  const inside = path.relative(ROOT, file);
  if (name.startsWith("private/") || inside.startsWith("..") || path.isAbsolute(inside)) return c.text("no", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/private-and-outside", async (c) => {
  const name = c.req.query("f") ?? "";
  const file = path.resolve(ROOT, name);
  if (name.startsWith("private/") && !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/folder-text-in-production", async (c) => {
  const file = path.resolve("/srv/files", c.req.query("f") ?? "");
  if (MODE !== "development" && !file.startsWith("/srv/files/")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// The quotes in a regex start no text.
app.get("/quotes-in-pattern", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.pathname.replace(/["']/g, "") === "/old" || !ALLOWED_HOSTS.has(url.hostname)) return c.text("no", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/slash-in-pattern", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.pathname.split(/[/"(]/).length > 9 || !ALLOWED_HOSTS.has(url.hostname)) return c.text("no", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/quotes-in-production", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.pathname.replace(/["']/g, "") === "/old" && !ALLOWED_HOSTS.has(url.hostname)) return c.text("no", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// After the check, a host of the code's own settings, or the same URL over HTTPS.
app.get("/host-of-settings", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.hostname = config.host;
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/host-of-environment", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (isStaging) url.host = process.env.STAGING_HOST;
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/to-https", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.href = url.href.replace("http:", "https:");
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/to-input", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.href = url.href.replace("example.com", c.req.query("host") ?? "");
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/to-other", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  const other = new URL(c.req.query("other") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.href = other.href.replace("http:", "https:");
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// The host stays what it was.
app.get("/same-host", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(`/v1/${c.req.query("id")}`, url);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/same-url", (c) => {
  let target: string | URL = c.req.query("u") ?? "";
  if (!ALLOWED_HOSTS.has(new URL(target).hostname)) return c.text("not allowed", 400);
  target = new URL(target);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/start-of-input", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(`/${c.req.query("id")}`, url);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});
