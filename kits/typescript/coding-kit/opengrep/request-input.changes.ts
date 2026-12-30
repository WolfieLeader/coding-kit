// Cases for request-input.yaml about a URL or a path that passed its check and then changes in part, sometimes, or behind
// a second check that lets it through. Opengrep gives a rule 5 seconds for each file, so the cases are in a few files.
import { readFile } from "node:fs/promises";
import path from "node:path";

// `config`, `settings` and `env` are fields of the request here, and not the configuration of the server.
app.post("/config-of-request", (req, res) => {
  const url = new URL(req.body.url);
  if (!ALLOWED_HOSTS.has(url.hostname)) return res.status(400).end();
  url.host = req.body.config.host;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.post("/settings-of-request", (req, res) => {
  const url = new URL(req.body.url);
  if (!ALLOWED_HOSTS.has(url.hostname)) return res.status(400).end();
  url.hostname = req.body.settings.webhookHost;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/config-of-server", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.host = c.env.UPSTREAM_HOST;
  // ok: coding-kit.ssrf
  return fetch(url);
});

// The second check, in the `if`, refuses some hosts, or not always, or the hosts that are allowed.
app.get("/second-check-one-host", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (next) {
    url = new URL(next);
    if (url.hostname === "localhost") return c.text("not allowed", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/second-check-blocklist", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (next) {
    url = new URL(next);
    if (BLOCKED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/second-check-in-production", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (next) {
    url = new URL(next);
    if (isProduction && !ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/second-check-inverted", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (next) {
    url = new URL(next);
    if (ALLOWED_HOSTS.has(url.hostname)) return c.text("known already", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/second-check-other-url", (c) => {
  const next = c.req.query("next");
  const other = new URL(c.req.query("other") ?? "");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (next) {
    url = new URL(next);
    if (url.hostname === "localhost") return c.text("not allowed", 400);
    if (!ALLOWED_HOSTS.has(other.hostname)) return c.text("not allowed", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/second-check-protocol", (c) => {
  const next = c.req.query("next");
  let url = c.req.query("u") ?? "";
  if (!ALLOWED_HOSTS.has(new URL(url).hostname)) return c.text("not allowed", 400);
  if (next) {
    url = next;
    if (!url.startsWith("https://")) return c.text("not allowed", 400);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/second-check-no-separator", async (c) => {
  const other = c.req.query("other");
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  if (other) {
    file = path.resolve(ROOT, other);
    if (!file.startsWith(ROOT)) return c.text("not found", 404);
  }
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/second-check-folder", async (c) => {
  const other = c.req.query("other");
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  if (other) {
    file = path.resolve(ROOT, other);
    if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  }
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/second-check-host", (c) => {
  const host = c.req.query("host");
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (host) {
    url.host = host;
    if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

// A change after the second check.
app.get("/changed-after-second-check", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (next) {
    url = new URL(next);
    if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
    url.host = c.req.query("host") ?? "";
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/same-change-after-second-check", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (isStrict) {
    url = new URL(c.req.query("next") ?? "");
    if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
    url = new URL(c.req.query("next") ?? "");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// Sometimes the new value, and sometimes the old one.
app.get("/maybe-next", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = next ? new URL(next) : url;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/maybe-old", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = next === undefined ? url : new URL(next, url);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/maybe-chained", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = isStrict ? url : next ? new URL(next) : url;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/maybe-chained-old", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = isStrict ? url : isBeta ? new URL("/beta", url) : withPath(url, "/v1");
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/next-or-old", (c) => {
  let url = c.req.query("u") ?? "";
  if (!ALLOWED_HOSTS.has(new URL(url).hostname)) return c.text("not allowed", 400);
  url = c.req.query("next") ?? url;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/next-or-old-too", (c) => {
  let url = c.req.query("u") ?? "";
  if (!ALLOWED_HOSTS.has(new URL(url).hostname)) return c.text("not allowed", 400);
  url = c.req.query("next") || url;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/maybe-file", async (c) => {
  const other = c.req.query("other");
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  file = other ? path.resolve(ROOT, other) : file;
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/maybe-index", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  file = path.extname(file) ? file : path.join(file, "index.html");
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/parsed", (c) => {
  let url = URL.parse(c.req.query("u") ?? "", BASE_URL);
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = URL.parse(c.req.query("next") ?? "", url);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/maybe-parsed", (c) => {
  const next = c.req.query("next");
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = next ? URL.parse(next, url) : url;
  // ruleid: coding-kit.ssrf
  return fetch(url);
});
