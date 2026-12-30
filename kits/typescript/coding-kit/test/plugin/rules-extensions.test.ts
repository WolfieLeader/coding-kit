import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { isTanstackPackage } from "../../src/plugin/ast.ts";
import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("tsx");

const plainCompare = (operator: string, name: string) => [{ messageId: "plainCompare", data: { name, operator } }];
tester.run("no-plain-secret-compare (Object.is and searches)", getRule("no-plain-secret-compare"), {
  valid: [
    "export const same = (previous: State, next: State) => Object.is(previous, next);",
    "export const isEmpty = (token: string) => Object.is(token, undefined);",
    "export const same = (token: string, stored: string) => is(token, stored);",
    "export const same = (token: string, stored: string) => shape.is(token, stored);",
    // A hash lookup doesn't read the text from the left.
    "export const known = (token: string) => tokens.has(token);",
    // Asks what a text looks like, not whether it is the secret.
    'export const isJwt = (token: string) => token.includes(".");',
    'const PREFIX = "sk_"; export const isKey = (apiKey: string) => apiKey.indexOf(PREFIX) === 0;',
    // Keeps a secret out of a message.
    "export const leaks = (detail: string, secret: string) => detail.includes(secret);",
    "export const has = (token: string, letter: string) => token.includes(letter);",
  ],
  invalid: [
    {
      code: "export const allowed = (apiKey: string, stored: string) => Object.is(apiKey, stored);",
      errors: plainCompare("Object.is()", "apiKey"),
    },
    {
      code: "export const allowed = (request: Request) => !Object.is(request.headers.get('x-token'), process.env.ADMIN_TOKEN);",
      errors: plainCompare("Object.is()", "x-token"),
    },
    {
      code: "export const allowed = (signature: string, signatures: string[]) => signatures.includes(signature);",
      errors: plainCompare(".includes()", "signature"),
    },
    {
      code: "export const allowed = (authHeader: string, apiKey: string) => authHeader.indexOf(apiKey) !== -1;",
      errors: plainCompare(".indexOf()", "authHeader"),
    },
    {
      code: 'export function verify(sent: { signatures: string[] }, body: string) { const expected = createHmac("sha256", key).update(body).digest("hex"); return sent.signatures.includes(expected); }',
      errors: plainCompare(".includes()", "createHmac"),
    },
  ],
});

const E = 'import * as E from "effect";\n';
const effectCase = (messageId: string, code: string) => ({ code, errors: [{ messageId }] });
tester.run("effect-error-channel (Effect under another name)", getRule("effect-error-channel"), {
  valid: [
    `${E}export const a = E.Effect.gen(function* () { return yield* E.Effect.fail(new Gone()); });`,
    // Another package's `Effect`, and another module of this one.
    'import * as E from "./effects.ts"; import "effect";\nexport const a = E.Effect.tryPromise(() => load());',
    `${E}export const a = E.Schedule.tryPromise(() => load());`,
  ],
  invalid: [
    effectCase("missingCatchMapper", `${E}export const a = E.Effect.tryPromise(() => load());`),
    effectCase("throwInGenerator", `${E}export const a = E.Effect.gen(function* () { throw new Gone(); });`),
    effectCase("throwInGenerator", `${E}export const a = E.Effect.fn("a")(function* () { throw new Gone(); });`),
    effectCase("swallowedError", `${E}export const a = load.pipe(E.Effect.catchCause(() => E.Effect.void));`),
    effectCase("swallowedError", `${E}export const a = load.pipe(E.Effect.ignoreCause);`),
    effectCase("floatingEffect", `${E}E.Effect.log("lost");`),
    effectCase(
      "missingCatchMapper",
      'import { Effect as Fx } from "effect";\nexport const a = Fx.tryPromise(() => load());',
    ),
  ],
});

const built = '"SELECT id FROM users WHERE name = \'" + name + "\'"';
const sqlCase = (messageId: string, code: string) => ({ code, errors: [{ messageId }] });
const classes = 'import Cursor from "pg-cursor";\nimport QueryStream from "pg-query-stream";\n';
tester.run("no-raw-sql-sinks (streams and cursors)", getRule("no-raw-sql-sinks"), {
  valid: [
    'export const rows = (name: string) => client.stream("SELECT id FROM users WHERE name = $1", [name]);',
    'export const rows = (name: string) => db.cursor("SELECT id FROM users WHERE name = $1", [name]);',
    // No SQL: a chat model's stream, whose text holds the words of a query.
    'export const answer = (name: string) => model.stream("Select a gift with care for \'" + name + "\'");',
    'import Cursor from "pg-cursor";\nexport const rows = (name: string) => client.query(new Cursor("SELECT id FROM users WHERE name = $1", [name]));',
    `import Cursor from "./cursor.ts";\nexport const at = (name: string) => new Cursor("Update for '" + name + "'");`,
    'export const rows = (name: string) => client.query({ text: "SELECT id FROM users WHERE name = $1", values: [name] });',
  ],
  invalid: [
    sqlCase("interpolatedSql", `export const rows = (name: string) => client.stream(${built});`),
    sqlCase("interpolatedSql", `export const rows = (name: string) => db.cursor(${built});`),
    sqlCase("interpolatedSql", `export const rows = (name: string) => client.query({ text: ${built} });`),
    sqlCase(
      "interpolatedSql",
      `export function rows(name: string) { const text = ${built}; return client.query({ text, values: [] }); }`,
    ),
    sqlCase(
      "interpolatedSql",
      `import Cursor from "pg-cursor";\nexport const rows = (name: string) => client.query(new Cursor(${built}));`,
    ),
    sqlCase(
      "interpolatedSql",
      `import QueryStream from "pg-query-stream";\nexport const rows = (name: string) => new QueryStream(${built});`,
    ),
    sqlCase(
      "interpolatedSql",
      "export const rows = (name: string) => client.stream(`SELECT id FROM users WHERE name = '${name}'`);",
    ),
    ...[
      "client.query({ text: `SELECT pg_advisory_lock(${id})` })",
      "client.query({ text: `SELECT pg_advisory_lock(${id})` as string })",
      "client.query({ sql: `SELECT pg_advisory_lock(${id})` })",
      "client.query({ text: `SELECT id FROM users WHERE name = '${id}'` as string })",
      "client.query(`SELECT pg_advisory_lock(${id})` as string)",
      "client.query(`SELECT pg_advisory_lock(${id})`)",
      "new Cursor(`SELECT pg_advisory_lock(${id})`)",
      "new Cursor(`SELECT id FROM users WHERE name = '${id}'`)",
      "new QueryStream(`SELECT pg_advisory_lock(${id})`)",
    ].map((query) => sqlCase("interpolatedSql", `${classes}export const run = (id: string) => ${query};`)),
    sqlCase(
      "interpolatedSql",
      "export function run(id: string) { const query = { text: `SELECT pg_advisory_lock(${id})` }; return client.query(query); }",
    ),
  ],
});
// `REPLACE INTO` is SQLite's and MySQL's, and holds no other word of SQL that the quick look could go by.
tester.run("no-raw-sql-sinks (each statement by itself)", getRule("no-raw-sql-sinks"), {
  valid: [],
  invalid: [
    "`REPLACE INTO t VALUES ('${id}')`",
    "`MERGE INTO t USING s ON t.id = '${id}'`",
    "`INSERT INTO t VALUES ('${id}')`",
    "`DELETE FROM t WHERE id = '${id}'`",
    "`update t set a = '${id}'`",
  ].map((sql) => ({ code: `export const run = (id: string) => ${sql};`, errors: [{ messageId: "interpolatedSql" }] })),
});

const openers = [{ openers: ["withTenant", "inTransaction"] }];
const outer = (tx: string) => [{ messageId: "outerDbInTx", data: { outer: "db", tx } }];
const onTenant = (body: string, param = "t"): string =>
  `export const add = (id: string) => withTenant(id, async (${param}) => { ${body} });`;
tester.run("drizzle-no-outer-db-in-tx openers", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    { code: onTenant("await t.insert(users).values({ id });"), options: openers },
    { code: onTenant("await bind(db, t).add(id);"), options: openers },
    // Only a name that the option lists opens a transaction by itself.
    { code: onTenant("await db.insert(users).values({ id });") },
    { code: onTenant("await db.insert(users).values({ id });").replace("withTenant", "withCache"), options: openers },
    // No handle to use instead: the wrapper keeps the transaction somewhere else.
    { code: onTenant("await db.insert(users).values({ id });", ""), options: openers },
  ],
  invalid: [
    { code: onTenant("await db.insert(users).values({ id });"), options: openers, errors: outer("t") },
    { code: onTenant("await addUser(db, id);", "scoped"), options: openers, errors: outer("scoped") },
    {
      code: "export const add = (id: string) => store.inTransaction(function (q) { return db.delete(users).where(eq(users.id, id)); });",
      options: openers,
      errors: outer("q"),
    },
  ],
});

const strictStyle = [{ allowForwarded: false }];
const forwarded = [{ messageId: "forwardedStyle" }];
tester.run("no-inline-styles allowForwarded", getRule("no-inline-styles"), {
  valid: [
    { code: "export const Row = (props: Props) => <li style={props.style} />;" },
    { code: 'const Bar = () => <i style={{ "--w": width }} />;', options: strictStyle },
    { code: 'const vars = { "--w": width }; const Bar = () => <i style={vars} />;', options: strictStyle },
  ],
  invalid: [
    "export const Row = (props: Props) => <li style={props.style} />;",
    "export const Row = ({ style }: Props) => <li style={style} />;",
    "export const Row = ({ style: rootStyle }: Props) => <li style={rootStyle} />;",
    "export const Row = ({ style }: { style?: { width: number } }) => <li style={style} />;",
    'export const Row = ({ style }: { style?: Pick<CSSProperties, "width"> }) => <li style={{ ...style }} />;',
    "export const Row = ({ isOn, ...rest }: Props) => <li style={isOn ? rest.style : undefined} />;",
    "export const Row = ({ style }: Props) => { const own = style; return <li style={own} />; };",
  ].map((code) => ({ code, options: strictStyle, errors: forwarded })),
});

const strictColumns = [{ strict: true }];
const drizzle = 'import { eq } from "drizzle-orm";\n';
const wholeRow = [{ messageId: "wholeRow", data: { name: "select" } }];
tester.run("require-select-columns strict", getRule("require-select-columns"), {
  valid: [
    { code: `${drizzle}export const views = async () => toViews(await db.select().from(users));` },
    {
      code: `${drizzle}export const views = async () => toViews(await db.select({ id: users.id }).from(users));`,
      options: strictColumns,
    },
    // They give no rows: the query around them names its own columns, or asks only whether there is a row.
    { code: `${drizzle}export const recent = db.select().from(users).as("recent");`, options: strictColumns },
    { code: `${drizzle}export const recent = db.$with("recent").as(db.select().from(users));`, options: strictColumns },
    { code: `${drizzle}export const text = db.select().from(users).toSQL();`, options: strictColumns },
    { code: `${drizzle}export const some = exists(db.select().from(users));`, options: strictColumns },
  ],
  invalid: [
    {
      code: `${drizzle}export const views = async () => toViews(await db.select().from(users));`,
      options: strictColumns,
      errors: wholeRow,
    },
    {
      code: `${drizzle}const [u] = await db.select().from(users); log(u.a, u.b, u.c, u.d, u.e, u.f);`,
      options: strictColumns,
      errors: wholeRow,
    },
    // What the code does with the rows still says more.
    {
      code: `${drizzle}const [u] = await db.select().from(users); log(u.name);`,
      options: strictColumns,
      errors: [{ messageId: "fewColumns" }],
    },
  ],
});

const root = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-sibling-tests-")));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
for (const file of ["src/routes/tests/orders.security.test.ts", "src/routes/admin/tests/audit.security.test.ts"]) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), 'it("refuses a stranger", check);', "utf8");
}
const route = (file: string) => ({ code: "export const handler = () => true;", filename: join(root, file) });
const elsewhere = [{ testsDir: "test/sec" }];
tester.run("require-route-security-test (a tests folder beside the route)", getRule("require-route-security-test"), {
  valid: [
    route("src/routes/orders.ts"),
    route("src/routes/admin/audit.ts"),
    { ...route("src/routes/orders.ts"), options: elsewhere },
  ],
  invalid: ["src/routes/audit.ts", "src/routes/admin/orders.ts"].map((file) => ({
    ...route(file),
    errors: [{ messageId: "missingSecurityTest" }],
  })),
});

describe("isTanstackPackage", () => {
  it.each([
    ["@tanstack/react-query", "query", true],
    ["@tanstack/query-core", "query", true],
    ["@tanstack/react-start", "start", true],
    ["@tanstack/start", "start", true],
    ["@tanstack/react-router", "start", false],
    ["@tanstack/start/server", "start", false],
    ["@tanstack/", "start", false],
    ["other/@tanstack/start", "start", false],
  ])("says of %s and %s: %s", (source, word, expected) => {
    expect(isTanstackPackage(source, word)).toBe(expected);
  });

  it.each(["query", "start"])("reads a long name of %s in the time that its length takes", (word) => {
    const source = `@tanstack/${word.repeat(40_000)}!`;
    const start = performance.now();
    expect(isTanstackPackage(source, word)).toBe(false);
    // 10 times the text took 100 times as long.
    expect(performance.now() - start).toBeLessThan(250);
  });
});

describe("require-image-dimensions", () => {
  it("reads a page of many <style> tags in the time that its length takes", async () => {
    const { rule } = await getRule("require-image-dimensions");
    const timeOf = (tags: number): number => {
      const text = `<div>${"<style>a{}".repeat(tags)}</div>`;
      const img = { type: "JSXOpeningElement", range: [0, 1], name: { type: "JSXIdentifier", name: "img" } };
      const box = { type: "JSXElement", range: [0, text.length], openingElement: { attributes: [] } };
      Object.assign(img, { attributes: [], parent: { type: "JSXElement", range: [0, 1], parent: box } });
      const visitor = rule.create({
        filename: "page.tsx",
        cwd: "/",
        options: [],
        sourceCode: { text, getText: () => text },
        report: () => {},
      } as never);
      const start = performance.now();
      visitor["JSXOpeningElement"]?.(img as never);
      return performance.now() - start;
    };
    timeOf(100);
    // 20 times the text took 400 times as long. The slowest machine reads this much in far less.
    expect(timeOf(20_000)).toBeLessThan(250);
  });
});

/** The rule, which stops at a file where it looks `variable` up in the scopes more often than `limit`. */
async function countingLookups(name: string, variable: string, limit: number): ReturnType<typeof getRule> {
  const { rule } = await getRule(name);
  const create: typeof rule.create = (context) => {
    let lookups = 0;
    const getScope: typeof context.sourceCode.getScope = (node) => {
      if (node.name === variable) lookups += 1;
      if (lookups > limit) throw new Error(`${name} looked ${variable} up more than ${String(limit)} times`);
      return context.sourceCode.getScope(node);
    };
    const sourceCode = Object.create(context.sourceCode, { getScope: { value: getScope } });
    return rule.create(Object.create(context, { sourceCode: { value: sourceCode } }));
  };
  // Without `createOnce`, which Oxlint prefers.
  return { name, rule: { meta: rule.meta, create } };
}

// Each comparison read the whole file again to learn whether a page runs it: 4,000 of them took over 40 seconds. One
// read looks `document` up once, and finds a variable of this file, so it reads on to the end.
const COMPARISONS = 100;
const comparisons = "check((token: string) => token === storedToken); ".repeat(COMPARISONS);
tester.run(
  "no-plain-secret-compare (a long file of comparisons)",
  countingLookups("no-plain-secret-compare", "document", 1),
  {
    valid: [],
    invalid: [
      {
        name: "reads the file once",
        code: `const document = load(); document.open(); ${comparisons}`,
        errors: COMPARISONS,
      },
    ],
  },
);

const arbitrary = [{ messageId: "arbitraryValue" }];
tester.run("no-arbitrary-values (every length, in every form)", getRule("no-arbitrary-values"), {
  valid: [
    // The whole screen or box is no number that someone picked.
    '<p className="[--cap:100dvh] [--w:100vw] [--part:100cqw]" />',
    '<p className="[--cap:0dvh] [--at:50%] [--angle:45deg] [--wait:200ms]" />',
    '<p className={"flex " + "min-h-dvh"} />',
    'const sizes = { sm: "p-2", lg: "p-4" }; <p className={sizes[size]} />',
    // Another key of the same object is not what this element gets.
    'const sizes = { sm: "p-2", lg: "min-h-[86dvh]" }; <p className={sizes.sm} />',
    '<p className={["flex", "p-2"].join(" ")} />',
    "<p className={`w-[var(--${name})]`} />",
    '<p title={"min-h-[86dvh]" + name} />',
    'const text = { cap: "min-h-[86dvh]" }; <p title={text.cap} />',
  ],
  invalid: [
    '<p className="min-h-[86dvh]" />',
    '<p className="max-w-[30ch]" />',
    '<p className="[--sheet-cap:86dvh]" />',
    '<p className="[--measure:30ch]" />',
    '<p className="md:[--w:42.5vw]" />',
    '<p className="[--cap:calc(100dvh-30svh)]" />',
    '<p className="[--part:33cqw]" />',
    '<p className="[--rule:2pt]" />',
    "<p className={`flex min-h-[86dvh] ${extra}`} />",
    '<p className={`flex ${isOn ? "max-w-[30ch]" : ""}`} />',
    "<p className={`flex [--sheet-cap:86dvh] ${extra}`} />",
    'cn("flex", isOn && "min-h-[86dvh]");',
    'cn("flex", { "[--sheet-cap:86dvh]": isOn });',
    'const cap = "[--sheet-cap:86dvh]"; <p className={cap} />',
    'const cap = "max-w-[30ch]"; cn("flex", cap);',
    '<p className={"flex min-h-[86dvh] " + extra} />',
    '<p className={extra + " [--sheet-cap:86dvh]"} />',
    'cn("flex " + (isOn ? "max-w-[30ch]" : ""));',
    'const sizes = { sm: "p-2", lg: "min-h-[86dvh]" }; <p className={sizes.lg} />',
    'const sizes = { sm: "p-2", lg: "min-h-[86dvh]" } as const; <p className={sizes[size]} />',
    'const sizes = { sm: "p-2", lg: { box: "min-h-[86dvh]" } }; cn(sizes.lg.box);',
    '<p className={["flex", "min-h-[86dvh]"].join(" ")} />',
    'const parts = ["flex", "max-w-[30ch]"]; <p className={parts.filter(Boolean).join(" ")} />',
    'const variants = { size: { sm: "max-w-[30ch]" } }; cva("flex", { variants });',
    'const Sheet = () => <Dialog contentClassName="min-h-[86dvh]" />;',
  ].map((code) => ({ code, errors: arbitrary })),
});

const reported = (messageId: string) => [{ messageId }];
const inTest = 'it("checks the cart", () => { looksLike(cart, saved); });';
const noAssertion = 'it("checks the cart", () => { cart.add(1); });';
tester.run("no-unfailable-test assertFunctionNames", getRule("no-unfailable-test"), {
  valid: [{ code: inTest, options: [{ assertFunctionNames: ["looksLike"] }] }],
  invalid: [
    { code: inTest, errors: reported("noAssertion") },
    { code: noAssertion, options: [{ assertFunctionNames: ["looksLike"] }], errors: reported("noAssertion") },
  ],
});

const sendsEnv = "export const show = (answer) => answer.json(process.env);";
tester.run("no-sensitive-output contextNames", getRule("no-sensitive-output"), {
  valid: [{ code: sendsEnv }],
  invalid: [{ code: sendsEnv, options: [{ contextNames: ["answer"] }], errors: reported("wholeEnv") }],
});

tester.run("design-system-footguns banFootgunClasses and allowZZero", getRule("design-system-footguns"), {
  valid: [
    { code: '<p className="h-screen" />', options: [{ banFootgunClasses: false }] },
    { code: '<p className="z-0" />', options: [{ banNumericZIndex: true }] },
    { code: '<p className="z-0" />', options: [{ allowZZero: false }] },
  ],
  invalid: [
    { code: '<p className="h-screen" />', options: [{ banFootgunClasses: true }], errors: reported("footgunClass") },
    {
      code: '<p className="z-0" />',
      options: [{ banNumericZIndex: true, allowZZero: false }],
      errors: reported("numericZIndex"),
    },
  ],
});

const redacted = 'import { Redacted } from "effect"; ';
tester.run("no-redacted-value revealMethods", getRule("no-redacted-value"), {
  valid: [{ code: `${redacted}Redacted.make(key);`, options: [{ revealMethods: ["open"] }] }],
  invalid: [
    { code: `${redacted}Redacted.open(key);`, options: [{ revealMethods: ["open"] }], errors: reported("reveal") },
    // Without the option, a member that the rule doesn't know is only refused as a use of the whole module.
    { code: `${redacted}Redacted.open(key);`, errors: reported("whole") },
  ],
});

const helper = "export const createdAt = () => timestamp();";
const makesTable = 'import { appTable } from "drizzle-orm/pg-core"; export const users = appTable("users", {});';
tester.run("schema-table-exports helperFiles and builders", getRule("schema-table-exports"), {
  valid: [
    { code: helper, filename: "src/db/parts.ts", options: [{ helperFiles: ["parts.ts"] }] },
    { code: makesTable, filename: "src/db/schema.ts", options: [{ builders: ["appTable"] }] },
  ],
  invalid: [
    { code: helper, filename: "src/db/parts.ts", errors: reported("nonTableExport") },
    // The option takes the place of the default, `columns.ts`.
    {
      code: helper,
      filename: "src/db/columns.ts",
      options: [{ helperFiles: ["parts.ts"] }],
      errors: reported("nonTableExport"),
    },
    {
      code: 'export * from "./parts.ts";',
      filename: "src/db/schema.ts",
      options: [{ helperFiles: ["parts.ts"] }],
      errors: reported("nonTableExport"),
    },
    { code: makesTable, filename: "src/db/schema.ts", errors: reported("nonTableExport") },
  ],
});

const usesFixture = { code: 'import { cart } from "../cart/checks/cart.ts";', filename: "src/modules/orders/add.ts" };
tester.run("deep-module-boundaries testFolders", getRule("deep-module-boundaries"), {
  valid: [],
  invalid: [
    {
      ...usesFixture,
      options: [{ roots: ["src/modules"], testFolders: ["checks"] }],
      errors: reported("crossModuleFixture"),
    },
    { ...usesFixture, options: [{ roots: ["src/modules"] }], errors: reported("internalImport") },
  ],
});

tester.run("structured-logs allowConsole", getRule("structured-logs"), {
  valid: [{ code: 'console.log("ready");', options: [{ allowConsole: true }] }],
  invalid: [{ code: 'console.log("ready");', errors: reported("noConsole") }],
});

const disabled = "// oxlint-disable-next-line no-debugger -- the test needs a real stop\ndebugger;";
tester.run("disable-needs-reason lockedRules", getRule("disable-needs-reason"), {
  valid: [{ code: disabled }],
  invalid: [{ code: disabled, options: [{ lockedRules: ["no-debugger"] }], errors: reported("lockedRule") }],
});

const discards = 'import { leave } from "./router.ts"; export const load = () => { leave("/login"); };';
const own = { packages: ["./router.ts"], functions: ["leave"] };
tester.run("throw-route-answers packages and functions", getRule("throw-route-answers"), {
  valid: [
    { code: discards },
    { code: discards, options: [{ packages: own.packages }] },
    { code: discards, options: [{ functions: own.functions }] },
  ],
  invalid: [
    {
      code: discards,
      options: [own],
      errors: reported("discarded"),
      output: discards.replace(" leave(", " throw leave("),
    },
  ],
});
