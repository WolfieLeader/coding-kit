import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

/**
 * Code that leads back to itself, half-typed or right (`url.href = url.href + "/"`), once in front of each kind of call
 * that a rule reads. A rule that follows it without an end takes the whole lint run down with it.
 */
const LOOPS: readonly string[] = [
  "const x = x;",
  'const x = x + "a";',
  "const x = `${x}`;",
  "const x = x ?? x.data;",
  "const x = a ? x : x.id;",
  "const x = { ...x, url: x, a: x.a };",
  "const x = [x, ...x];",
  "const x = new URL(x);",
  "const x = new URL(x.pathname, x.origin);",
  "const x = new Set(x);",
  "const { x } = x;",
  "const { x } = new URL(x);",
  "const { origin: x } = new URL(x);",
  'const [x] = x.split(".");',
  "const x = x[x];",
  "const x = x(x);",
  "const x = parse(x);",
  "const x = Query.parse(x);",
  "const x = z.object({ a: x }).parse(x);",
  "const x = z.lazy(() => x);",
  "const x = await read(x);",
  "const x = await (await fetch(x)).json(x);",
  'const x = path.join(x, "a");',
  "const x = decodeURIComponent(x);",
  "const x = x.map((x) => decodeURIComponent(x));",
  'const x = createHash("sha256").update(x).digest("hex");',
  "const x = () => x();",
  "const x = (y) => x(x(y));",
  "function x(y) { return x(x(y)); }",
  "class x extends x {}",
  "const y = x; const x = y;",
  "const y = { x }; const x = y.x;",
  "const y = () => x; const x = y();",
  "let x = y; x = x + x;",
  "let x; if (!ALLOWED.has(x)) x = x;",
  'const x = new URL(c.req.url); x.href = x.href + "/";',
  "const x = new URL(c.req.url); x.host = x.host; x.hostname = `www.${x.hostname}`;",
  "const x = new URL(c.req.url); x.href = new URL(x.pathname, x).href; x.host = x;",
  "const y = new URL(c.req.url); const x = new URL(y); y.href = x.href; x.href = y.href;",
  "for (const x of x) {",
  "if (x === x && x.has(x)) {",
];

/** Sixty lines that each use the one before twice. The time to read them must not double with each. */
const STEPS: readonly ((now: string, before: string) => string)[] = [
  (now, before) => `const ${now} = ${before} + ${before};`,
  (now, before) => `const ${now} = \`\${${before}}\${${before}}\`;`,
  (now, before) => `const ${now} = a ? ${before} : ${before};`,
  (now, before) => `const ${now} = ${before} ?? ${before};`,
  (now, before) => `const ${now} = [${before}, ...${before}];`,
  (now, before) => `const ${now} = { ...${before}, a: ${before}, href: ${before} };`,
  (now, before) => `const ${now} = new URL(${before}, ${before});`,
  (now, before) =>
    `const ${now} = new URL("/a", ${before}); ${now}.host = ${before}.host; ${now}.href = ${before}.href;`,
  (now, before) => `const ${now} = parse(${before}, ${before});`,
  (now, before) => `const ${now} = z.union([${before}, ${before}]);`,
  (now, before) => `const ${now} = (y) => ${before}(${before}(y));`,
  (now, before) => `function ${now}(y) { return y ? ${before}(y) : ${before}(y + y); }`,
  (now, before) => `let ${now} = ${before}; if (a) ${now} = ${before};`,
  (now, before) => `const ${now} = ${before}.map((y) => ${before}(y));`,
  (now, before) => `const ${now} = decodeURIComponent(${before}.replace(/</g, ${before}));`,
];

const chain = (step: (now: string, before: string) => string): string =>
  [
    "const x0 = c.req.query(q);",
    ...Array.from({ length: 60 }, (_, i) => step(`x${i + 1}`, `x${i}`)),
    "const x = x60;",
  ].join("\n");

/** Helpers that a rule runs on a few texts. Run without a limit, each takes hours, or all the memory. */
const doubling = (first: string, step: (before: string) => string): string =>
  [`const t0 = ${first};`, ...Array.from({ length: 60 }, (_, i) => `const t${i + 1} = ${step(`t${i}`)};`)].join(" ");
const HEAVY: readonly string[] = [
  String.raw`/^https:\/\/([\w-]+\.?)+\/$/.test(next) && next.startsWith("https://my-shop-checkout.example.com")`,
  "`${t60}`.length > 0",
  "t60.length > 0",
  'next.replaceAll("", next.replaceAll("", "$\'$`$\'$`")).replaceAll("", next.replaceAll("", "$\'$`$\'$`")).length > 0',
].map((test, index) => {
  const before = [
    "",
    doubling("next", (last) => `[${last}, ${last}]`),
    doubling("next", (last) => `${last} + ${last}`),
    "",
  ][index];
  return `const safeUrl = (next) => { ${before} return ${test} ? next : "/"; }; const x = safeUrl(c.req.query("next"));`;
});

/** What the rules look at: each line gives `x` to another kind of call. */
const USES = `
  exec(x); exec(\`ls \${x}\`); spawn("git", ["clone", x]); spawn("sh", ["-c", x]); spawn("cmd", ["/c", "a", x]);
  spawn("git", [path.join(x, "a"), x.slice(1), \`\${x}\`]); $\`\${{ raw: x }}\`; eval(x); new Function(x); new RegExp(x);
  await fetch(x); await fetch(\`\${x}/a\`); await fetch(x.origin + x); await fetch(new URL(x, x));
  if (x) return c.redirect(x); if (x) return c.redirect(\`\${x.origin}/a\`); if (x) return res.redirect(\`https://\${x}/a\`);
  if (!ALLOWED.has(x)) return c.redirect(x.href); location.href = x; location.assign(x.href); location.href = \`\${x}\`;
  if (x.host !== HOST) return; window.location.replace(x);
  await mail(\`https://\${x}/a?token=\${x}\`); await mail("https://" + x.host + x);
  c.html(\`<p>\${x}</p>\`); c.html(decodeURIComponent(x.pathname)); res.send("<p>" + x.replace(/</g, x)); res.send(x);
  new Response(x, { headers: x }); new Response(\`<p>\${x}\`, { headers: { "content-type": "text/html" } });
  element.innerHTML = x; element.innerHTML = x.html; document.write(x); app.div.prop("innerHTML", x);
  sql.raw(x); sql.raw(x.a.b); db.query(\`SELECT \${x}\`); db.query("SELECT " + x); db.execute(sql.raw(x.join(x)));
  await db.update(rows).set({ n: x.n + 1, m: x }).where(eq(rows.id, x.id)); await db.delete(rows).where(x);
  await db.insert(rows).values(x); await db.insert(rows).values({ ...x }); db.users.find(x); db.users.findOne({ a: x });
  decodeJwt(x); decodeJwt(x.id_token).sub; decodeJwt(x.data.id_token).sub; await jwtVerify(x, x); jwt.sign(x, x, x);
  createHash("md5").update(x); createHash("sha256").update(password + x).digest(x); hash(createHash("sha256").update(x));
  crypto.subtle.importKey("raw", x, x, false, x); createCipheriv(x, x, x); timingSafeEqual(x, x); if (x === secret) x();
  localStorage.setItem("token", x); localStorage.setItem("a", JSON.stringify({ token: x.data })); sessionStorage.token = x;
  setCookie(c, "session", x, x); c.header("Cache-Control", x); c.header("Location", x); res.set(x, x); res.cookie("sid", x, x);
  cors({ origin: x, credentials: true }); cors(x); app.use(cors({ origin: (o) => x })); headers.set("Access-Control-Allow-Origin", x);
  window.addEventListener("message", x); window.addEventListener("message", (event) => { x(event.data.x); });
  parent.postMessage(x, "*"); if (x.endsWith("example.com")) x(); if (x.origin.includes("example.com")) x();
  readFileSync(x); readFile(path.join(ROOT, x)); writeFile(\`\${ROOT}/\${x}\`, x); import(x); require(x); JSON.parse(x); fs.chmod(x, x);
  logger.info(x); logger.info({ token: x }); logger.info(\`user \${x}\`); console.log(x); span.setAttribute("email", x);
  for (const key in x) { target[key] = x[key]; } Object.assign(target, x); target[x] = x; target[x][x] = x;
  await x.safeParse(x); x.parse(x); schema.safeParse(x); bcrypt.compare(x, x); await verify(x, x); c.json(x, 403);
  if (x.isAdmin) x(); if (x.role === "admin") x(); throw new Error(x); setTimeout(x, x); setInterval(x, x); x.sort(x);
  useEffect(() => { setX(x); }, [x]); useQuery({ queryKey: x, queryFn: x }); app.get("/a", x); app.post(x, x); app.use(x);
  registerTool("a", { inputSchema: x }, x); createServerFn().validator(x).handler(x); app.openapi(x, (c) => c.req.valid("json").x);
`;

const packageRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

describe("code that leads back to itself", () => {
  let folder = "";

  beforeAll(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-loops-")));
    const rules = Object.fromEntries(Object.keys(codingKitRules).map((name) => [`coding-kit/${name}`, "error"]));
    const jsPlugins = [join(packageRoot, "src", "plugin", "index.ts")];
    writeFileSync(
      join(folder, ".oxlintrc.json"),
      JSON.stringify({ plugins: [], categories: { correctness: "off" }, jsPlugins, rules }),
    );
  });

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  /** Lints one file for each piece of code, and returns what broke. */
  const broken = (codes: readonly string[]): readonly string[] => {
    const imports = [
      'import { exec, spawn } from "node:child_process";',
      'import { createHash } from "node:crypto";',
      'import path from "node:path";',
      'import { decodeJwt, jwtVerify } from "jose";',
      'import { Hono } from "hono";',
    ].join("\n");
    const files = codes.map((code, index) => {
      const file = join(folder, `${index}.ts`);
      const end = code.endsWith("{") ? "}" : "";
      writeFileSync(file, `${imports}\nexport const run = async (c, req, res) => {\n${code}\n${USES}${end}\n};\n`);
      return file;
    });
    // 30 seconds of processor time, and not of the clock: beside the other checks of `verify`, 3 seconds of work took 35.
    const oxlint = join(packageRoot, "node_modules", ".bin", "oxlint");
    const { stdout, error, signal } = spawnSync(
      "sh",
      [
        "-c",
        'ulimit -t 30 && exec "$0" "$@"',
        oxlint,
        "--config",
        join(folder, ".oxlintrc.json"),
        "--format",
        "json",
        ...files,
      ],
      { encoding: "utf8", cwd: folder, maxBuffer: 2 ** 28, timeout: 280_000 },
    );
    if (error !== undefined || signal !== null) return [`oxlint stopped: ${String(error ?? signal)}`];
    const { diagnostics } = JSON.parse(stdout) as {
      readonly diagnostics: readonly { readonly code?: string; readonly message: string; readonly filename: string }[];
    };
    return codes.flatMap((code, index) => {
      const found = diagnostics.filter(({ filename }) => basename(filename) === `${index}.ts`);
      const errors = found.filter((one) => one.code?.startsWith("coding-kit(") !== true);
      return found.length === 0 ? [`${code}: nothing reported`] : errors.map(({ message }) => `${code}: ${message}`);
    });
  };

  it("breaks no rule", () => {
    expect(broken(LOOPS)).toEqual([]);
  }, 300_000);

  it("runs no helper of the file for long", () => {
    expect(broken(HEAVY)).toEqual([]);
  }, 300_000);

  it("takes no rule twice the time for each line", () => {
    expect(broken(STEPS.map(chain))).toEqual([]);
  }, 300_000);
});
