// Cases for request-input.yaml about what a check in front of a request or a file decides. Opengrep gives a rule 5
// seconds for each file, so the cases are in a few files.
import fs, { statSync, writeFileSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { readFile, readFile as read, rename, rename as move } from "node:fs/promises";
import path from "node:path";

// The start of a path says nothing while `..` is in it.
app.get("/unresolved", async (c) => {
  const target = `/srv/files/${c.req.query("name")}`;
  if (!target.startsWith("/srv/files/")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(target));
});

app.get("/unresolved-around", async (c) => {
  const target = ROOT + "/" + c.req.query("name");
  if (target.startsWith(ROOT + "/")) {
    // ruleid: coding-kit.path-traversal
    return c.body(await readFile(target));
  }
  return c.text("not found", 404);
});

app.get("/warned-path", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) console.warn("odd path");
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/refused-folder", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file.startsWith("/etc/")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/refused-folder-around", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith("/etc/")) {
    // ruleid: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
  return c.text("not found", 404);
});

app.get("/resolved-around", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file.startsWith(ROOT + path.sep)) {
    // ok: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
  return c.text("not found", 404);
});

app.get("/resolved-throws", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) throw new Error("not found");
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// `join` and `normalize` take the `..` out too, and `realpath` also follows links.
app.get("/joined", async (c) => {
  const file = path.join("/srv/files", c.req.query("f") ?? "");
  if (!file.startsWith("/srv/files/")) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/real", async (c) => {
  // ruleid: coding-kit.path-traversal
  const file = await fsp.realpath(path.join(ROOT, c.req.query("f") ?? ""));
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// `Promise.resolve` is no path's.
app.get("/promised", async (c) => {
  const file = await Promise.resolve(`/srv/files/${c.req.query("f")}`);
  if (!file.startsWith("/srv/files/")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// On Windows, `path.relative("C:\\files", "D:\\keys")` is `D:\keys`, which starts with no `..`.
app.get("/relative-other-drive", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (inside.startsWith("..")) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/relative-warned", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) {
    console.warn("odd path");
  }
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/relative-throws", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (path.isAbsolute(inside)) throw new Error("not found");
  if (inside.startsWith("..")) throw new Error("not found");
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/relative-around", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (!inside.startsWith("..") && !path.isAbsolute(inside)) {
    // ok: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// Under another name, and as the second path.
app.post("/moved", async (c) => {
  const name = c.req.query("name") ?? "";
  // ruleid: coding-kit.path-traversal
  await read(`/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await rename("/srv/uploads/new", `/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await fsp.copyFile("/srv/uploads/new", `/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  fs.cpSync("/srv/uploads", `/srv/files/${name}`, { recursive: true });
  // ruleid: coding-kit.path-traversal
  await fs.promises.link("/srv/uploads/new", `/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await move("/srv/uploads/new", `/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  fs.symlinkSync("/srv/uploads/new", `/srv/files/${name}`);
  // ok: coding-kit.path-traversal
  await rename("/srv/uploads/new", path.join("/srv/files", path.basename(name)));
  // What is written, and not where.
  // ok: coding-kit.path-traversal
  await fsp.writeFile("/srv/files/last", name);
  return c.body(null, 204);
});

app.post("/written", async (c) => {
  // What is written, and not where.
  // ok: coding-kit.path-traversal
  writeFileSync("/srv/files/last.json", JSON.stringify(await c.req.json()));
  return c.body(null, 204);
});

// The check also guards the rest of its own condition.
app.get("/resolved-in-try", (c) => {
  let file = "";
  try {
    file = path.resolve(ROOT, `.${decodeURIComponent(c.req.path)}`);
  } catch {
    return c.text("not found", 404);
  }
  // ok: coding-kit.path-traversal
  if (!file.startsWith(ROOT + path.sep) || !statSync(file).isFile()) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(fs.readFileSync(file));
});

app.get("/asked-too-early", (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  // ruleid: coding-kit.path-traversal
  if (!statSync(file).isFile() || !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(fs.readFileSync(file));
});

app.get("/resolved-and-file", (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  // ok: coding-kit.path-traversal
  const isPage = file.startsWith(ROOT + path.sep) && statSync(file).isFile();
  // ruleid: coding-kit.path-traversal
  const isOther = !file.startsWith(ROOT + path.sep) && statSync(file).isFile();
  return c.json({ isPage, isOther });
});

// Next.js: these throw.
export async function RedirectingPage() {
  const url = new URL((await headers()).get("x-target") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) notFound();
  // ok: coding-kit.ssrf
  return fetch(url);
}

// A return somewhere in the branch is not the end of it.
app.get("/sometimes-refused", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    if (isStrict) return c.text("not allowed", 400);
    console.warn("odd host");
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

// Each of these lets a path through only when it is in the folder.
app.get("/not-folder-or-in-it", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!(file === ROOT || file.startsWith(ROOT + path.sep))) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/resolved-else", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) {
    return c.text("not found", 404);
  } else {
    // ok: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
});

app.get("/resolved-around-else", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file === ROOT || file.startsWith(ROOT + path.sep)) {
    // ok: coding-kit.path-traversal
    return c.body(await readFile(file));
  } else {
    // ruleid: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
});

app.get("/hidden-or-outside", async (c) => {
  const name = c.req.query("f") ?? "";
  const file = path.resolve(ROOT, name);
  if (name.startsWith(".") || !file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/relative-else", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) {
    return c.text("not found", 404);
  } else {
    // ok: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
});

app.get("/relative-not", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if (!(inside && !inside.startsWith("..") && !path.isAbsolute(inside))) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// The check decides nothing when something else can let the request through.
app.get("/refused-in-production", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "api.example.com" && isProduction) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/list-in-production", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (isProduction && !ALLOWED_HOSTS.has(url.hostname)) {
    return c.text("not allowed", 400);
  } else {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
});

app.get("/http-alone", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.protocol !== "https:" && url.hostname !== "api.example.com") return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/pattern-in-production", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!/^(?:api|files)\.example\.com$/.test(url.hostname) && isProduction) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-or-dev", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (ALLOWED_HOSTS.has(url.hostname) || isDev) {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/dev-or-two", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (isDev || url.hostname === "a.example.com" || url.hostname === "b.example.com") {
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/not-allowed-or-dev", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!(ALLOWED_HOSTS.has(url.hostname) || isDev)) return c.text("not allowed", 400);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/folder-in-production", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep) && isProduction) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/folder-or-dev", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (file.startsWith(ROOT + path.sep) || isDev) {
    // ruleid: coding-kit.path-traversal
    return c.body(await readFile(file));
  }
  return c.text("not found", 404);
});

app.get("/relative-in-production", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  const inside = path.relative(ROOT, file);
  if ((inside.startsWith("..") || path.isAbsolute(inside)) && isProduction) return c.text("not found", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/dev-and-outside", (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  // ruleid: coding-kit.path-traversal
  if ((isProduction && !file.startsWith(ROOT + path.sep)) || !statSync(file).isFile()) return c.text("no", 404);
  // ruleid: coding-kit.path-traversal
  return c.body(fs.readFileSync(file));
});

// It still decides beside a question that only asks for more, or whether there is a URL.
app.get("/two-refused-around", (c) => {
  const url = URL.parse(c.req.query("u") ?? "");
  if (url && url.hostname !== "a.example.com" && url.hostname !== "b.example.com") return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/allowed-and-either", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (ALLOWED_HOSTS.has(url.hostname) && (isDev || url.protocol === "https:")) {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/not-both", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!(url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname))) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

// What was checked is not what is asked for.
app.get("/host-after-check", async (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  // ok: coding-kit.ssrf
  await fetch(url);
  url.hostname = c.req.query("host") ?? "";
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/url-after-check", (c) => {
  let url = new URL(c.req.query("u") ?? "");
  if (url.hostname !== "api.example.com") return c.text("not allowed", 400);
  url = new URL(c.req.query("next") ?? "");
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/host-in-branch", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (url.hostname === "api.example.com") {
    url.host = c.req.query("host") ?? "";
    // ruleid: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/host-assigned", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  Object.assign(url, { host: c.req.query("host") });
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/host-sometimes", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  if (c.req.query("host")) {
    url.hostname = c.req.query("host") ?? "";
  }
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

app.get("/file-after-check", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  file = path.resolve(ROOT, c.req.query("other") ?? "");
  // ruleid: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// Changed before the check, or to something that the code wrote.
app.get("/host-before-check", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  url.hostname = c.req.query("host") ?? "";
  if (!ALLOWED_HOSTS.has(url.hostname)) return c.text("not allowed", 400);
  url.hostname = "api.example.com";
  url.pathname = "/v1";
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/redirects", async (c) => {
  let url = new URL(c.req.query("u") ?? "");
  for (let hops = 0; hops < 3; hops += 1) {
    if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("not allowed");
    // ok: coding-kit.ssrf
    const response = await fetch(url, { redirect: "manual" });
    url = new URL(response.headers.get("location") ?? "", url);
  }
  return c.body(null, 204);
});

app.get("/index", async (c) => {
  let file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (!file.startsWith(ROOT + path.sep)) return c.text("not found", 404);
  file = path.join(file, "index.html");
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

// Other ways to write a check that holds.
app.get("/other-words", (c) => {
  const target = c.req.query("u") ?? "";
  if (typeof target === "string" && new URL(target).hostname !== "api.example.com") return c.text("no", 400);
  // ok: coding-kit.ssrf
  return fetch(target);
});

app.get("/other-words-class", (c) => {
  const url = URL.parse(c.req.query("u") ?? "");
  if (url instanceof URL && url.hostname !== "api.example.com") return c.text("no", 400);
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/with-a-note", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (
    url.protocol !== "https:" || // it isn't encrypted (and a caller's proxy could read it
    /* or */ !ALLOWED_HOSTS.has(url.hostname)
  ) {
    return c.text("not allowed", 400);
  }
  // ok: coding-kit.ssrf
  return fetch(url);
});

app.get("/in-table", (c) => {
  const url = new URL(c.req.query("u") ?? "");
  if (HOSTS[url.hostname] !== undefined) {
    // ok: coding-kit.ssrf
    return fetch(url);
  }
  return c.text("not allowed", 400);
});

app.get("/folder-in-template", async (c) => {
  const file = path.resolve(ROOT, c.req.query("f") ?? "");
  if (ROOT !== file && !file.startsWith(`${ROOT}${path.sep}`)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});

app.get("/absolute-or-outside", async (c) => {
  const name = c.req.query("f") ?? "";
  const file = path.resolve(ROOT, name);
  if (name.startsWith("/") || !file.startsWith(ROOT + SEPARATOR)) return c.text("not found", 404);
  // ok: coding-kit.path-traversal
  return c.body(await readFile(file));
});
