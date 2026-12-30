// Cases for request-input.yaml about a URL or a path that changes and is checked again, and about more ways to write a
// folder check. Opengrep gives a rule 5 seconds for each file, so the cases are in a few files.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

// The second check has the same words as the first, and it is about the new URL.
app.get("/again", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  await fetch(url);
  url = new URL(c.req.query("next") ?? "");
  // ruleid: coding-kit.ssrf
  await fetch(url);
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-other-words", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(c.req.query("next") ?? "");
  // ruleid: coding-kit.ssrf
  await fetch(url);
  if (url.hostname !== "api.example.com") return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-host", async (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
  url.hostname = c.req.query("host") ?? "";
  // ruleid: coding-kit.ssrf
  await fetch(url);
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-three-times", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(c.req.query("second") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(c.req.query("third") ?? "");
  // ruleid: coding-kit.ssrf
  await fetch(url);
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-sometimes", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (c.req.query("next")) {
    url = new URL(c.req.query("next") ?? "");
    // ruleid: coding-kit.ssrf
    await fetch(url);
    if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-around", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (ALLOWED_HOSTS.has(url.hostname)) {
    // ok: coding-kit.ssrf
    await fetch(url);
    url = new URL(c.req.query("next") ?? "");
    // ruleid: coding-kit.ssrf
    await fetch(url);
    if (ALLOWED_HOSTS.has(url.hostname)) {
      // ok: coding-kit.ssrf
      return fetch(url);
    }
  }
  return c.text("not allowed", 400);
});

app.get("/again-pattern", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!/^(?:api|files)\.example\.com$/.test(url.hostname)) return c.text("not allowed", 400);
  url = new URL(c.req.query("next") ?? "");
  // ruleid: coding-kit.ssrf
  await fetch(url);
  if (!/^(?:api|files)\.example\.com$/.test(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

// The second check asks about the URL before it changes.
app.get("/again-too-early", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(c.req.query("next") ?? "");
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-warned", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url = new URL(c.req.query("next") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) console.warn("odd host");
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/file-again", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  await stat(file);
  file = path.resolve(ROOT, c.req.query("other") ?? "");
  // ruleid: coding-kit.path-traversal
  await stat(file);
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/file-again-other-words", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  file = path.resolve(ROOT, c.req.query("other") ?? "");
  // ruleid: coding-kit.path-traversal
  await stat(file);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/file-again-around", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file.startsWith(ROOT + path.sep)) {
    file = path.resolve(ROOT, c.req.query("other") ?? "");
    // ruleid: coding-kit.path-traversal
    await stat(file);
    if (file.startsWith(ROOT + path.sep)) {
      // ok: coding-kit.path-traversal
      return c.body(await readFile(file));
    }
  }
  return c.text("not found", 404);
});

app.get("/relative-again", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  let inside = path.relative(ROOT, file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return c.text("not found", 404);
  file = path.resolve(ROOT, c.req.query("other") ?? "");
  inside = path.relative(ROOT, file);
  // ruleid: coding-kit.path-traversal
  await stat(file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/file-and-asked-again", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  file = path.resolve(ROOT, c.req.query("other") ?? "");
  // ok: coding-kit.path-traversal
  if (!file.startsWith(ROOT + path.sep) || !(await stat(file)).isFile()) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// In a loop, an `if` or a `try`.
app.get("/again-in-loop", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
  for (const next of c.req.queries("next") ?? []) {
    // ok: coding-kit.ssrf
    await fetch(url);
    url = new URL(next, url);
    // ruleid: coding-kit.ssrf
    await fetch(url);
    if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/never-again-in-loop", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
  for (const next of c.req.queries("next") ?? []) {
    // ruleid: coding-kit.ssrf
    await fetch(url);
    url = new URL(next, url);
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-in-try", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "api.example.com") return c.text("not allowed", 400);
  try {
    // ok: coding-kit.ssrf
    const response = await fetch(url, { redirect: "manual" });
    if (response.status === 302) {
      url = new URL(c.req.query("next") ?? "");
      if (!ALLOWED_HOSTS.has(url.hostname)) {
        console.warn("odd host");
        return c.text("not allowed", 400);
      }
      // ok: coding-kit.ssrf
      await fetch(url);
    }
  } catch {
    return c.text("failed", 502);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/never-again-in-try", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  try {
    url = new URL(c.req.query("next") ?? "");
  } catch {
    console.warn("odd URL");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/changed-in-else", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (isStrict) {
    console.warn("strict");
  } else {
    url = new URL(c.req.query("next") ?? "");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/file-changed-in-if", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  if (c.req.query("other")) {
    file = path.resolve(ROOT, c.req.query("other") ?? "");
  }
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/again-in-if", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.json({ error: "not allowed" }, 400);
  if (c.req.query("next")) {
    url = new URL(c.req.query("next") ?? "");
    if (!ALLOWED_HOSTS.has(url.hostname)) {
      console.warn("odd host", { host: url.hostname });
      return c.json({ error: "not allowed" }, 400);
    }
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/sometimes-again-in-if", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.json({ error: "not allowed" }, 400);
  if (c.req.query("next")) {
    url = new URL(c.req.query("next") ?? "");
    if (!ALLOWED_HOSTS.has(url.hostname)) {
      if (isStrict) return c.json({ error: "not allowed" }, 400);
    }
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/changed-in-else-if", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (isStrict) {
    console.warn("strict");
  } else if (c.req.query("next")) {
    url = new URL(c.req.query("next") ?? "");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/changed-at-the-end-of-branch", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (ALLOWED_HOSTS.has(url.hostname)) {
    // ok: coding-kit.ssrf
    await fetch(url);
    url = new URL(c.req.query("next") ?? "");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/again-after-if", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (c.req.query("next")) {
    url = new URL(c.req.query("next") ?? "");
  }
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.search = "";
  // ok: coding-kit.ssrf
  return fetch(url);
});

// A short name, which is also in the text of the new value.
app.get("/short-name", async (c) => {
  let f = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!f.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  await stat(f);
  f = path.resolve(ROOT, c.req.query("file") ?? "");
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(f));
});

// Another variable with the same name.
app.get("/other-url", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  const paths = c.req.queries("next")?.map((next) => {
    const url = new URL(next);
    return url.pathname;
  });
  console.info(paths);
  // ok: coding-kit.ssrf
  return fetch(url);
});
