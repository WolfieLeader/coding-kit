import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");

const reported = (messageId: string, codes: readonly string[], options?: readonly unknown[]): Cases["invalid"] =>
  codes.map((code) => ({
    code,
    errors: [{ messageId }],
    ...(options === undefined ? {} : { options: options as never }),
  }));

const VM = `import vm from "node:vm";\n`;

ts.run("no-code-from-input: every way to reach what runs text", getRule("no-code-from-input"), {
  valid: [
    `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); require("./plugin.cjs");`,
    `import { Worker } from "node:worker_threads"; new Worker(new URL("./worker.js", import.meta.url), { workerData: req.body });`,
    `new Worker(req.body.name);`,
    `${VM}vm.runInNewContext.call(vm, "1 + 1", { input: req.body });`,
    // An object of the program's own class.
    `class Query { constructor(readonly text: string) {} copy(req: Request) { return new this.constructor(req.body); } }`,
    `Reflect.construct(Query, [req.body]);`,
    `import("data:text/javascript,export default 1");`,
    `import v8 from "node:v8"; new v8.Deserializer(await readFile("cache.bin"));`,
    `const label = encodeURIComponent(req.query.name); import("./a.js?" + VERSION);`,
  ],
  invalid: [
    ...reported("loadsInput", [
      `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); require(req.query.name);`,
      `import { createRequire } from "node:module"; const load = createRequire(import.meta.url); load(req.query.name);`,
      `import { createRequire } from "node:module"; createRequire(import.meta.url)(req.query.name);`,
      `import { Worker } from "node:worker_threads"; new Worker(req.body.file);`,
      `import { Worker } from "worker_threads"; new Worker(new URL(req.query.job, import.meta.url));`,
      `import("data:text/javascript," + encodeURIComponent(req.body.code));`,
      "import(`data:text/javascript;base64,${btoa(req.body.code)}`);",
      'import(`data:text/javascript;base64,${Buffer.from(req.body.code).toString("base64")}`);',
    ]),
    ...reported("runsInput", [
      `${VM}const { runInNewContext } = vm; runInNewContext(req.body.code);`,
      `${VM}const run = vm.runInThisContext; run(req.body.code);`,
      `${VM}vm.runInNewContext.call(vm, req.body.code);`,
      `${VM}vm.runInNewContext.apply(vm, [req.body.code]);`,
      `${VM}Reflect.apply(vm.runInNewContext, vm, [req.body.code]);`,
      `${VM}Reflect.construct(vm.Script, [req.body.code]);`,
      `Reflect.construct(Function, [req.body.code]);`,
      `Reflect.construct(Function, ["a", req.body.code]);`,
      `(async () => {}).constructor(req.body.code)();`,
      `const AsyncFunction = (async () => {}).constructor; new AsyncFunction("db", req.body.code);`,
      `const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor; new AsyncFunction(req.body.code);`,
      `globalThis["Function"](req.body.code)();`,
      `const F = Function; new F(req.body.code);`,
      `[].filter.constructor(req.body.code)();`,
    ]),
    ...reported("trustsSender", [
      `import v8 from "node:v8"; new v8.Deserializer(await req.arrayBuffer()).readValue();`,
      `import { Deserializer } from "v8"; new Deserializer(Buffer.from(req.body));`,
      `import { deserialize } from "node:v8"; const read = deserialize; read(req.body);`,
    ]),
  ],
});

ts.run("no-plain-secret-compare: names, consts and prefixes", getRule("no-plain-secret-compare"), {
  valid: [
    `if (step === Step.Otp) next();`,
    `if (req.body.method === METHODS.OTP) next();`,
    `if (req.body.kind === "pin") next();`,
    `if (req.query.token.startsWith("sk_")) use(req.query.token);`,
    `if (req.headers.authorization.startsWith("Bearer ")) next();`,
    `const BEARER = "Bearer "; if (req.headers.authorization.startsWith(BEARER)) next();`,
    `if (req.query.token.startsWith(tokenPrefix)) next();`,
    // A marker in a provider's stream.
    `function isNew(token: string, resume?: { token: string }) { return token !== resume?.token; }`,
    `if (req.query.token === page.token) next();`,
    // A public name in DNS.
    "function isDkim(name: string, tokens: string[], domain: string) { return tokens.some((token) => name === `${token}._domainkey.${domain}`); }",
    // The caller sent both.
    `const session = await readSessionFromRequest(request); if (session !== request.query.token) deny();`,
    `const kept = await readBlockFromRequest(request); if (request.query.token === kept.recipientToken) deny();`,
    // Kept again under the same key right below.
    `async function remember(tokens: Record<string, unknown>, address: string, token: string) {
      if (tokens[address] === token) return;
      const next = { ...tokens };
      next[address] = token;
      await save(next);
    }`,
    // Its own lock file.
    `async function release(handle: Handle) {
      const raw = await readFile(handle.path, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed.token !== handle.token) throw new Error("not ours");
    }`,
    // The same record, field by field.
    `const owns = (found: Info, info: Info) => found.id === info.id && found.version === info.version && found.url === info.url && found.pid === info.pid && found.password === info.password;`,
    // A request that goes out, whose own key the program moves to another header.
    'function move(event: Hook, saved: string[]) { const authorization = event.request.headers.get("authorization"); const match = saved.find((key) => authorization === `Bearer ${key}`); if (!match) return; event.request.headers.delete("authorization"); event.request.headers.set("x-key", match); }',
  ],
  invalid: reported("plainCompare", [
    `if (req.body.pin === user.pin) allow();`,
    `if (req.body.pinCode === user.pinCode) allow();`,
    `if (req.body.mfaCode === user.mfaCode) allow();`,
    `if (req.body.tfaCode !== row.tfaCode) deny();`,
    `if (req.body.backupCode === row.backupCode) allow();`,
    `if (req.body.authCode === row.authCode) allow();`,
    `if (req.body.loginCode === row.loginCode) allow();`,
    `if (req.body.smsCode === row.smsCode) allow();`,
    `if (req.body.emailCode === row.emailCode) allow();`,
    `if (req.body.securityCode === row.securityCode) allow();`,
    `const given = req.body.code; if (EXPECTED_OTP === given) allow();`,
    `const input = req.body.code; if (ADMIN_PASSCODE === input) allow();`,
    `const input = req.body.code; if (process.env.ADMIN_PASSCODE === input) allow();`,
    `const want = process.env.API_SECRET; const got = req.headers.get("authorization"); if (got === want) allow();`,
    `const want = process.env.API_SECRET; if (req.query.key === want) allow();`,
    `const auth = req.headers.authorization; if (auth.startsWith("Bearer " + process.env.API_SECRET)) allow();`,
    `const signature = req.headers.get("x-signature"); if (signature.startsWith(expectedSignature)) allow();`,
    // Lists and files that a stranger can still guess at.
    'const authorization = req.headers.get("authorization"); const match = API_KEYS.find((key) => authorization === `Bearer ${key}`);',
    `function isValid(token: string) { return API_TOKENS.some((known) => known === token); }`,
    `const saved = JSON.parse(await readFile("token.json", "utf8")); if (saved.token !== req.query.token) deny();`,
    `const user = await getUserFromRequest(request); if (user.token !== request.query.token) deny();`,
    `if (given.email === user.email && given.password === user.password) allow();`,
  ]),
});

ts.run("require-origin-check: bare listeners and named messages", getRule("require-origin-check"), {
  valid: [
    `addEventListener("message", (event) => { if (event.origin !== SITE) return; run(event.data); });`,
    `import { addEventListener } from "./bus.ts"; addEventListener("message", (event) => run(event.data));`,
    // A worker hears only its own program.
    { code: `self.addEventListener("message", (event) => run(event.data));`, filename: "src/image.worker.ts" },
    `self.addEventListener("message", (event) => { self.postMessage(run(event.data)); });`,
    `addEventListener("message", (event) => { postMessage(run(event.data)); });`,
    `self.addEventListener("install", () => self.skipWaiting()); self.addEventListener("message", (event) => run(event.data));`,
    `const result = await load(accessToken); window.opener?.postMessage(result, "*");`,
    `const payload = { height: 10 }; window.parent.postMessage(payload, "*");`,
    `const payload = { accessToken }; window.parent.postMessage(payload, SITE);`,
    `const payload = { ...payload }; window.parent.postMessage(payload, "*");`,
  ],
  invalid: [
    ...reported("anyWindow", [
      `addEventListener("message", (event) => run(event.data));`,
      `globalThis.addEventListener("message", (event) => run(event.data));`,
      `const root = document.body; self.addEventListener("message", (event) => run(event.data, root));`,
      `globalThis.onmessage = (event) => run(event.data);`,
    ]),
    ...reported("anyReader", [
      `const payload = { accessToken }; window.opener?.postMessage(payload, "*");`,
      `const payload = JSON.stringify({ type: "login", token: session.token }); window.opener.postMessage(payload, "*");`,
      `const inner = { accessToken }; const payload = { type: "login", inner }; window.opener.postMessage(payload, "*");`,
    ]),
  ],
});

ts.run("no-dropped-check: void and a bare safeParse", getRule("no-dropped-check"), {
  valid: [
    `import { safeParse } from "./parser.ts"; safeParse(schema, input);`,
    `import { safeParse } from "valibot"; const result = safeParse(Schema, input);`,
    `void save(input);`,
    `import bcrypt from "bcrypt"; void bcrypt.compare(password, DUMMY_HASH);`,
  ],
  invalid: reported("dropped", [
    `import { timingSafeEqual } from "node:crypto"; void timingSafeEqual(a, b);`,
    `import bcrypt from "bcrypt"; void bcrypt.compare(password, hash);`,
    `import bcrypt from "bcrypt"; void (await bcrypt.compare(password, hash));`,
    `import { safeParse } from "valibot"; safeParse(Schema, input);`,
    `import { safeParse as check } from "valibot"; void check(Schema, input);`,
    `import { safeParseAsync } from "valibot"; await safeParseAsync(Schema, input);`,
    `import * as v from "valibot"; void v.safeParse(Schema, input);`,
    `import { safeParse } from "zod/v4/core"; safeParse(Schema, input);`,
  ]),
});

const CHILD = `import { spawn } from "node:child_process";\n`;

ts.run("no-shell-exec: flags after the flag, and the other shells", getRule("no-shell-exec"), {
  valid: [
    `${CHILD}spawn("sh", ["-e", scriptPath]);`,
    `${CHILD}spawn("bash", ["-c", "--", "ls -l"]);`,
    `${CHILD}spawn("bash", ["-c", 'echo "$1"', "_", name]);`,
    `${CHILD}spawn("bash", ["-c", "-e", 'echo "$1"', "_", name]);`,
    `${CHILD}spawn("pwsh", ["-File", scriptPath]);`,
    `${CHILD}spawn("pwsh", ["-ExecutionPolicy", policy]);`,
    'import { $ } from "bun"; await $`sh -e ${script}`;',
    'import { $ } from "bun"; await $`git log -- ${file}`;',
  ],
  invalid: reported("noDynamicShell", [
    `${CHILD}spawn("sh", ["-c", "--", cmd]);`,
    `${CHILD}spawn("bash", ["-c", "-e", cmd]);`,
    `${CHILD}spawn("bash", ["-c", "-o", "pipefail", cmd]);`,
    `${CHILD}spawn("bash", ["-ce", cmd]);`,
    `${CHILD}spawn("pwsh", ["-e", encoded]);`,
    `${CHILD}spawn("pwsh", ["-co", cmd]);`,
    `${CHILD}spawn("powershell.exe", ["-NoProfile", "-com", cmd]);`,
    `${CHILD}spawn("pwsh", ["-en", encoded]);`,
    `${CHILD}spawn("cmd", ["/k", cmd]);`,
    `${CHILD}spawn("cmd.exe", ["/d", "/s", "/K", cmd]);`,
    'import { $ } from "bun"; await $`sh -c -- ${cmd}`;',
    'import { $ } from "bun"; await $`bash -c -e ${cmd}`;',
    'import { $ } from "bun"; await $`cmd /k ${cmd}`;',
  ]),
});
