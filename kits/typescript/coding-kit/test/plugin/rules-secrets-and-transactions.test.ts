import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");
const plain = [{ messageId: "plainCompare" }];
const secret = [{ messageId: "sensitiveValue" }];
const outer = [{ messageId: "outerDbInTx" }];

const compares = (test: string): string => `export const check = (given: string, vault: Vault) => ${test};`;
const inTx = (body: string): string => `db.transaction(async (tx) => { ${body} });`;

tester.run("no-plain-secret-compare: codes, hashes and numbered names", getRule("no-plain-secret-compare"), {
  valid: [
    "vault.statusCode === given",
    "vault.countryCode === given",
    "vault.hasOtp === given",
    "given === Step.Otp",
    "given === METHODS.OTP",
    "vault.tokenHash === given",
    "vault.colorToken2 === given",
  ]
    .map(compares)
    .concat(
      "export const isSame = (password1: string, password2: string) => password1 === password2;",
      "export const isSame = (password: string, password2: string) => password === password2;",
    ),
  invalid: [
    "vault.otp === given",
    "vault.otpCode === given",
    "vault.totpCode !== given",
    "vault.passcode === given",
    "vault.resetCode === given",
    "vault.reset_code === given",
    "vault.emailVerificationCode === given",
    "vault.token2 === given",
    "vault.api_key_2 === given",
    "vault.passwordHash === given",
    "vault.password_hash === given",
    "vault.hashedPassword === given",
  ].map((test) => ({ code: compares(test), errors: plain })),
});

tester.run("no-plain-secret-compare: lists and order", getRule("no-plain-secret-compare"), {
  valid: [
    "vault.tokens.has(given)",
    'vault.tokens.includes("(")',
    "vault.designTokens.includes(given)",
    "vault.words.includes(given)",
    "[vault.name, vault.id].includes(given)",
    "vault.token.localeCompare(given) < 0",
    "vault.token.localeCompare(given) >= 0",
    "Buffer.compare(vault.token, given) > 0",
    // The name of a secret opens nothing.
    "vault.secrets.includes(secretName)",
    "vault.selectedTokens.includes(tokenId)",
    "vault.apiKeys.indexOf(row.id) >= 0",
    "[...vault.tokens].includes(tokenId)",
    "[...vault.words].includes(given)",
  ]
    .map(compares)
    .concat(
      'export const has = (text: string, word: string) => { const tokens = text.split(" "); return tokens.includes(word); };',
      // A list of fixed texts holds no secret, also when a const names each.
      'export const has = (given: string) => { const tokens = ["if", "else"]; return tokens.includes(given); };',
      'const PLUS = "+"; const SIGNS = [PLUS, "-"]; export const has = (given: string) => { const tokens = [...SIGNS, "*"]; return tokens.includes(given); };',
      // A list that leads back to itself.
      "export const check = (tokenId: string) => { const tokens = [...tokens]; return tokens.includes(tokenId); };",
      "export const sorted = (list: Row[]) => list.toSorted((a, b) => a.token.localeCompare(b.secret) || a.at - b.at);",
    ),
  invalid: [
    "vault.tokens.includes(given)",
    "vault.secrets.indexOf(given) !== -1",
    "vault.apiKeys.includes(given)",
    "[vault.token].includes(given)",
    "[vault.name, vault.token].includes(given)",
    "vault.secrets[0] === given",
    "given === vault.tokens[1]",
    "vault.token.localeCompare(given) === 0",
  ]
    .map((test) => ({ code: compares(test), errors: plain }))
    .concat(
      [
        "export const check = (token: string, given: string) => { const known = [token]; return known.includes(given); };",
        "export const check = (x: string, y: string, given: string) => { const tokens = [x, y]; return tokens.includes(given); };",
        'export const check = (x: string, given: string) => { const tokens = ["none", x]; return tokens.includes(given); };',
        "export const check = (tokens: string[], given: string) => [...tokens].includes(given);",
        "export const check = (tokens: string[], given: string) => { const all = [...tokens]; return all.indexOf(given) >= 0; };",
      ].map((code) => ({ code, errors: plain })),
    ),
});

const switches = (on: string, test: string): string =>
  `export const check = (given: string, vault: Vault) => { switch (${on}) { case ${test}: return true; default: return false; } };`;

tester.run("no-plain-secret-compare: a switch", getRule("no-plain-secret-compare"), {
  valid: [
    switches("vault.token", '"("'),
    switches("vault.tokenType", "given"),
    switches("vault.token", "undefined"),
    switches("vault.name", "given"),
    "export const check = (token: string) => { switch (token) { default: return false; } };",
  ],
  invalid: [
    { code: switches("vault.secretKey", "given"), errors: plain },
    { code: switches("given", "vault.apiKey"), errors: plain },
    { code: switches("vault.token", '"(": case given: case typed'), errors: [...plain, ...plain] },
  ],
});

tester.run("no-sensitive-output: what the caller sent", getRule("no-sensitive-output"), {
  valid: [
    "const { itemId } = await c.req.json(); console.log(itemId);",
    "const order = await c.req.json(); console.log(order.itemId);",
    "console.log((await c.req.json()).itemId);",
    'console.log(c.req.valid("param"));',
    'console.log(c.req.header("content-type"));',
    'console.log(cache.get("token"));',
    'console.log(typeof c.req.header("authorization"));',
    "const total = await response.json(); console.log(total);",
    // The caller gets back what the caller sent.
    "return c.json(await c.req.json());",
  ],
  invalid: [
    "console.log(await c.req.json());",
    "console.log(JSON.stringify(await request.json()));",
    "console.log(JSON.parse(await req.text()));",
    "console.log(req.body);",
    'console.log({ order: c.req.valid("json") });',
    "const order = await c.req.json(); console.log(order);",
    "const order = await c.req.json(); console.log({ order });",
    "const order = (await c.req.json()) ?? {}; console.log(order);",
  ]
    .map((code) => ({ code, errors: [{ messageId: "wholeBody" }] }))
    .concat(
      [
        'console.log(c.req.header("authorization"));',
        'console.log(request.headers.get("Cookie"));',
        'console.log({ from: req.get("x-api-key") });',
        'const from = c.req.header("authorization") ?? ""; console.log(from);',
      ].map((code) => ({ code, errors: secret })),
    ),
});

tester.run("no-sensitive-output: codes, keys and other names", getRule("no-sensitive-output"), {
  valid: [
    "console.log({ statusCode, certPem, publicKeyPem, pem });",
    "console.log(process.env.TLS_CERT_PEM);",
    'console.log({ otpCode: "sent", hasOtp });',
    "const size = secret.length; console.log(size);",
    "const digest = hashToken(token); console.log(digest);",
    "const { id: owner } = session; console.log(owner);",
    // The answer to whoever asked for a code names it.
    "c.json({ otpCode });",
    "const text = text ?? other; console.log(text);",
  ],
  invalid: [
    "console.log(otpCode);",
    "console.log({ reset_code: code });",
    "console.log(user.passcode);",
    "console.log({ signingKeyPem });",
    "const text = secret; console.log(text);",
    "const text = config.password; console.log(`got ${text}`);",
    "const { token: text } = session; console.log(text);",
    'const { token: text = "" } = session; console.log(text);',
    'const text = given ?? config.password ?? ""; console.log(text);',
  ]
    .map((code) => ({ code, errors: secret }))
    .concat(
      [
        "console.log(process.env.SIGNING_KEY_PEM);",
        "const text = process.env.SIGNING_KEY_PEM; console.log(text);",
        "const text = process.env.API_TOKEN; console.log(text);",
      ].map((code) => ({ code, errors: [{ messageId: "envSecret" }] })),
    ),
});

const words = [{ extraSensitiveWords: ["phone", "ipAddress", "email"] }];
const callees = [{ extraLogCallees: ["track", "telemetry.capture"] }];
const whole = [{ checkErrors: true }];

tester.run("no-sensitive-output: options", getRule("no-sensitive-output"), {
  valid: [
    // Without the options nothing changes.
    "console.log({ phone, email });",
    "track({ token });",
    "try { run(); } catch (error) { console.error(error); }",
    "console.error(error.cause);",
    ...[
      "console.log({ phoneVerified, hasPhone, emailId, phonetic });",
      "console.log({ phone: maskPhone(user.phone) });",
      "c.json({ phone });",
    ].map((code) => ({ code, options: words })),
    ...["backtrack({ token });", "telemetry.identify({ token });", "track({ itemId });"].map((code) => ({
      code,
      options: callees,
    })),
    ...[
      "try { run(); } catch (error) { console.error(error.name, error.code); }",
      'const error = "expired"; console.error(error);',
      "console.error(result.cause);",
      // A crash reporter needs the error itself.
      "try { run(); } catch (error) { Sentry.captureException(error); }",
      "Sentry.captureException(error, { extra: { itemId } });",
    ].map((code) => ({ code, options: whole })),
  ],
  invalid: [
    ...["console.log(user.phone);", "console.log({ phone_number });", "console.log({ ipAddress, itemId });"].map(
      (code) => ({ code, options: words, errors: secret }),
    ),
    { code: "console.log(userEmail);", options: words, errors: secret },
    // The words come on top of the ones that every project has.
    { code: "console.log(password);", options: words, errors: secret },
    ...["track({ token });", "this.telemetry.capture({ token });", "getTelemetry().telemetry.capture(token);"].map(
      (code) => ({ code, options: callees, errors: secret }),
    ),
    ...[
      "try { run(); } catch (error) { console.error(error); }",
      "try { run(); } catch (failed) { logger.error({ failed }); }",
      "load().catch((e) => { console.error(e); });",
      "console.error(error.cause);",
      "console.error(err.cause.cause);",
      'Sentry.captureMessage("failed", { extra: { error } });',
    ].map((code) => ({ code, options: whole, errors: [{ messageId: "errorObjectInLog" }] })),
    // What else the crash report holds is checked as ever.
    { code: "Sentry.captureException(error, { extra: { password } });", options: whole, errors: secret },
  ],
});

tester.run("drizzle-no-outer-db-in-tx: other names", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    inTx("const inner = tx; await inner.insert(orders).values(order);"),
    "const other = db; other.select().from(orders); db.transaction(async (tx) => { await tx.select().from(orders); });",
    // The tenant is no handle, and neither is a cache.
    "withTenant(tenantId, async (tx) => { await tx.insert(orders).values(order); audit(tenantId); });",
    "withTx(cache, async (tx) => { await tx.insert(orders).values(order); cache.delete(order.id); });",
    "const save = async (tx: Tx) => { await tx.insert(orders).values(order); }; db.transaction(save); db.select().from(orders);",
    "withTx(store, async (tx) => { const store = drizzle(tx); await tx.execute(q); await store.execute(q); });",
    "withTenant(id, async (tx) => { const db = drizzle(tx); await tx.execute(q); await db.execute(q); });",
    "withTenant(id, async (tx) => { const db = tx; await tx.execute(q); await db.execute(q); });",
    "class Orders { save = async (tx: Tx) => { await tx.insert(orders).values(order); }; run() { return this.db.transaction(this.save); } }",
    "class Orders { async save(tx: Tx) { await this.db.insert(orders).values(order); } run() { return this.db.transaction(this.other); } }",
    "const run = () => this.db.transaction(this.save);",
    "db.transaction(imported);",
    "db.transaction();",
  ],
  invalid: [
    "const other = db; db.transaction(async (tx) => { await other.select().from(orders); });",
    "const other = db; other.transaction(async (tx) => { await db.select().from(orders); });",
    inTx("const other = db; await other.insert(orders).values(order);"),
    "class Orders { save() { const db = this.db; return db.transaction(async (tx) => { await this.db.insert(orders).values(order); }); } }",
    "withTx(store, async (tx) => { await tx.insert(orders).values(order); await store.insert(users).values(user); });",
    "withTx(store, async (tx) => { await tx.insert(orders).values(order); await store.execute(q); });",
    "const save = async (tx: Tx) => { await db.insert(orders).values(order); }; db.transaction(save);",
    "db.transaction(save); async function save(tx: Tx) { await db.insert(orders).values(order); }",
    "async function save(tx: Tx) { await tx.insert(orders).values(order); await audit(db); } withRetries(save);",
    // The name `db` counts, whatever it was set from.
    "const db = c.var.drizzle; withTenant(id, async (tx) => { await tx.insert(orders).values(order); await db.insert(users).values(user); });",
    "const db = ctx.store; withTenant(id, async (tx) => { await tx.insert(orders).values(order); await audit(db); });",
    // One callback for two handles.
    "const save = async (tx: Tx) => { await db1.insert(orders).values(order); }; db1.transaction(save); other.transaction(save);",
    "const save = async (tx: Tx) => { await other.insert(orders).values(order); }; db1.transaction(save); other.transaction(save);",
    "class Orders { save = async (tx: Tx) => { await this.db.insert(orders).values(order); }; run() { return this.db.transaction(this.save); } }",
    "class Orders { async save(tx: Tx) { await this.db.insert(orders).values(order); } run() { return this.db.transaction(this.save.bind(this)); } }",
    "class Orders { async #save(tx: Tx) { await this.db.insert(orders).values(order); } run() { return this.db.transaction(this.#save); } }",
  ].map((code) => ({ code, errors: outer })),
});

const both = [{ disallowOuterHandleArg: true }];
const effects = [{ effectTransactions: true }];

tester.run("drizzle-no-outer-db-in-tx: options", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    inTx("await audit(tx, db);"),
    { code: inTx("await audit(tx, order);"), options: both },
    {
      code: "withTenant(id, async (tx) => { const db = tx; await tx.execute(q); await audit(tx, db); });",
      options: both,
    },
    "db.transaction((tx) => Effect.gen(function* () { yield* db.insert(orders).values(order); }));",
    'db.transaction(Effect.fn("save")(function* (tx) { yield* db.insert(orders).values(order); }));',
    {
      code: 'db.transaction(Effect.fn("save")(function* (tx) { yield* tx.insert(orders).values(order); }));',
      options: effects,
    },
    { code: 'db.transaction(Effect.succeed("save"));', options: effects },
  ],
  invalid: [
    { code: inTx("await audit(tx, db);"), options: both, errors: outer },
    { code: inTx("await audit({ tx, db });"), options: both, errors: outer },
    ...[
      "db.transaction((tx) => Effect.gen(function* () { yield* db.insert(orders).values(order); }));",
      'db.transaction(Effect.fn("save")(function* (tx) { yield* db.insert(orders).values(order); }));',
      "db.transaction(Effect.fn(function* (tx) { yield* db.insert(orders).values(order); }));",
      "const save = Effect.fnUntraced(function* (tx) { yield* db.insert(orders).values(order); }); db.transaction(save);",
      "const run = Effect.gen(function* () { yield* db.transaction((tx) => save(db)); });",
    ].map((code) => ({ code, options: effects, errors: outer })),
  ],
});

const answers = (header: string): string =>
  `app.get("/me", (c) => { const user = getCookie(c, "session"); ${header} return c.json(user); });`;

tester.run("no-public-cache-with-cookie: the header of one cache", getRule("no-public-cache-with-cookie"), {
  valid: [
    'c.header("CDN-Cache-Control", "no-store");',
    'c.header("CDN-Cache-Control", "private, max-age=300");',
    'c.header("CDN-Cache-Control", "max-age=0");',
    // The visitor's own browser may keep it.
    'c.header("Cache-Control", "max-age=300");',
  ]
    .map(answers)
    .concat('app.get("/prices", (c) => { c.header("CDN-Cache-Control", "max-age=300"); return c.json(prices); });'),
  invalid: [
    'c.header("CDN-Cache-Control", "max-age=300");',
    'c.header("cdn-cache-control", "public");',
    'c.header("Cloudflare-CDN-Cache-Control", "s-maxage=60");',
    'c.header("Surrogate-Control", `max-age=${TTL}`);',
  ].map((header) => ({ code: answers(header), errors: [{ messageId: "sharedAnswer" }] })),
});
