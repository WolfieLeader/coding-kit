import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { allowedInFile } from "../../src/plugin/file-exceptions.ts";
import { createTester, getRule, type Cases } from "./rule-tester.ts";

const tester = createTester("tsx");
const ts = createTester("ts");

const here = (file: string): string => join(process.cwd(), file);

type Options = Extract<Cases["valid"][number], { readonly code: string }>["options"];

/** The cases of one option: what it reports, by message, and what it still lets pass. */
const withOptions = (
  options: NonNullable<Options>,
  valid: readonly string[],
  invalid: Readonly<Record<string, readonly string[]>>,
  filename?: string,
) => {
  // A rule that takes no options refuses an empty list of them too.
  const given = options.length === 0 ? {} : { options };
  const place = filename === undefined ? given : { ...given, filename };
  return {
    valid: valid.map((code) => ({ code, ...place })),
    invalid: Object.entries(invalid).flatMap(([messageId, codes]) =>
      codes.map((code) => ({ code, ...place, errors: [{ messageId }] })),
    ),
  };
};
const byDefault = (valid: readonly string[], invalid: Readonly<Record<string, readonly string[]>>, filename?: string) =>
  withOptions([], valid, invalid, filename);

const FX = 'import * as Effect from "effect/Effect";\n';
const NAMED =
  'import { catchTag, fail, forEach, gen, map, promise, tryPromise, void as nothing, catchCause, ignoreCause } from "effect/Effect";\n';

tester.run(
  "effect-error-channel (functions imported by name)",
  getRule("effect-error-channel"),
  byDefault(
    [
      `${NAMED}export const a = tryPromise({ try: () => load(), catch: (cause) => new LoadError({ cause }) });`,
      `${NAMED}export const a = gen(function* () { return yield* fail(new Gone()); });`,
      `${NAMED}const ping = async () => { throw new Error("down"); };\nexport const a = promise(ping);`,
      'import { map } from "./lists.ts"; import "effect";\nexport const a = map(() => { throw new Error("x"); });',
      'import { type Effect } from "effect/Effect";\nexport const a = Effect.tryPromise({ try: load, catch: toError });',
      'import type { tryPromise } from "effect/Effect";\nconst tryPromise = (fn: () => void) => fn();\nexport const a = tryPromise(() => load());',
      'import { type map } from "effect/Effect";\nconst map = (x: unknown, fn: (v: unknown) => void) => fn(x);\nexport const a = map(user, (u) => { throw new Error(String(u)); });',
      'import type { Effect as Fx } from "effect";\nexport const a = Fx.tryPromise(() => load());',
    ],
    {
      missingCatchMapper: [
        `${NAMED}export const a = tryPromise(() => load());`,
        'import { tryPromise as attempt } from "effect/Effect";\nexport const a = attempt(() => load());',
      ],
      throwInCallback: [
        `${NAMED}export const a = map(user, (u) => { throw new Error(u.id); });`,
        `${NAMED}export const a = forEach(ids, (id) => { throw new Error(id); });`,
        `${NAMED}export const a = map(user, ((u) => { throw new Error(u.id); }) as Step);`,
      ],
      throwInGenerator: [`${NAMED}export const a = gen(function* () { throw new Error("x"); });`],
      rejectingPromise: [`${NAMED}export const a = promise(() => fetch(url));`],
      swallowedError: [
        `${NAMED}export const a = save(order).pipe(catchCause(() => nothing));`,
        `${NAMED}export const a = save(order).pipe(ignoreCause);`,
      ],
      floatingEffect: [`${NAMED}export function a() { forEach(ids, save); }`],
      failWithoutReturn: [`${NAMED}export const a = gen(function* () { yield* fail(new Gone()); });`],
    },
  ),
);

tester.run(
  "effect-error-channel (blind spots)",
  getRule("effect-error-channel"),
  byDefault(
    [
      // @effect/vitest runs what its tests return.
      `${FX}it.effect.each([1])("loads %s", (id) => Effect.map(load(id), check));`,
      `${FX}it.each([1])("loads %s", (id) => Effect.runPromise(load(id)));`,
      `${FX}each([1])("loads %s", (id) => Effect.succeed(id));`,
      `${FX}export const a = Effect.forEach(ids, (id) => Effect.fail(new Gone({ id })));`,
      `${FX}const step = () => { throw new Error("x"); }; run(step);`,
      `${FX}const options = { try: () => load(), catch: (cause) => new LoadError({ cause }) }; export const a = Effect.tryPromise(options);`,
      `${FX}export const wrap = (options: { try: () => Promise<A>; catch: (cause: unknown) => E }) => Effect.tryPromise(options);`,
      `${FX}export const a = Effect.tryPromise(read).pipe(Effect.mapError((cause) => new LoadError({ cause })));`,
      `${FX}export const a = Effect.promise(() => shelf.put(1));`,
      `${FX}export const a = Effect.promise(() => Promise.resolve(new Headers().get("a")));`,
      `${FX}export const a = Effect.promise(() => Promise.resolve(steps.bind(1).run()));`,
      `${FX}export const a = Effect.gen(function* () { return yield* new OutOfStock(); });`,
      `${FX}export const a = Effect.gen(function* () { const x = yield* new Lookup(); return x; });`,
      `${FX}export const a = Effect.onExit(work, (exit) => Exit.isFailure(exit) ? undo : done);`,
      // `onError` gives the cause alone.
      `${FX}export const a = Effect.onExit(work, (exit) => Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void);`,
      `${FX}export const a = Effect.onExit(work, (exit) => Exit.isSuccess(exit) ? Effect.void : Scope.close(scope, exit));`,
      `${FX}export const a = Effect.onExit(work, (exit) => Exit.isInterrupted(exit) ? undo : Effect.void);`,
      `${FX}export const a = Effect.all(ids.map(load), { mode: "result" });`,
      `${FX}export const a = Effect.all(ids.map(load), { concurrency: 4, mode: "result" });`,
    ],
    {
      testReturnsEffect: [
        `${FX}it.each([1])("loads %s", (id) => Effect.map(load(id), check));`,
        `${FX}test.for([1])("loads %s", (id) => { return Effect.map(load(id), check); });`,
        `${FX}it.skipIf(isSlow)("loads", () => Effect.map(load(1), check));`,
        `${FX}it.concurrent.each([1])("loads %s", (id) => Effect.map(load(id), check));`,
      ],
      throwInCallback: [
        `${FX}export const a = Effect.forEach(ids, (id) => { throw new Error(id); });`,
        `${FX}export const a = work.pipe(Effect.catchTag("Gone", (error) => { throw error; }));`,
        `${FX}export const a = work.pipe(Effect.catchTags({ Gone: () => { throw new Error("x"); } }));`,
        `${FX}const step = (user) => { throw new Error(user.id); }; export const a = Effect.map(load, step);`,
        `${FX}function step(user) { throw new Error(user.id); } export const a = load.pipe(Effect.flatMap(step));`,
      ],
      missingCatchMapper: [
        `${FX}export const a = Effect.tryPromise(read);`,
        `${FX}export const a = Effect.tryPromise(client.read);`,
        `${FX}const read = () => load(); export const a = Effect.tryPromise(read);`,
        `${FX}export const run = (read: () => Promise<A>) => Effect.tryPromise(read);`,
        `${FX}const options = { try: () => load() }; export const a = Effect.tryPromise(options);`,
      ],
      rejectingPromise: [
        `${FX}export const a = Effect.promise(() => env.DB.prepare("SELECT 1").run());`,
        `${FX}export const a = Effect.promise(() => env.DB.prepare(text).bind(id).raw());`,
        `${FX}export const a = Effect.promise(() => env.IMAGES_BUCKET.put(key, body));`,
        `${FX}export const a = Effect.promise(() => bucket.get(key));`,
        `${FX}export const a = Effect.promise(() => reader.select({ id: users.id }).from(users).where(isOpen));`,
        `${FX}export const a = Effect.promise(() => writer.insert(users).values(row));`,
      ],
      failWithoutReturn: [
        `${FX}class OutOfStock extends Data.TaggedError("OutOfStock")<{ id: string }> {} export const a = Effect.gen(function* () { yield* new OutOfStock({ id }); });`,
        `${FX}export const a = Effect.gen(function* () { yield* new errors.LoadError({ id }); });`,
      ],
      onExitOnlyOnFailure: [
        `${FX}export const a = Effect.onExit(work, (exit) => Exit.isFailure(exit) ? undo : Effect.void);`,
        `${FX}export const a = Effect.onExit(work, (exit) => Exit.isSuccess(exit) ? Effect.void : undo);`,
      ],
      allOfMap: [
        `${FX}export const a = Effect.all(ids.map(load));`,
        `${FX}export const a = Effect.all(ids.map(load), { mode: "default" });`,
      ],
    },
  ),
);

const loop = (body: string): string =>
  `${FX}export const a = Effect.gen(function* () { for (const id of ids) { ${body} } });`;
tester.run(
  "effect-error-channel (checkNPlusOneHelpers)",
  getRule("effect-error-channel"),
  withOptions(
    [{ checkNPlusOneHelpers: true }],
    [
      loop("yield* Effect.logInfo(id);"),
      loop("if (!id) return yield* Effect.fail(new Gone());"),
      loop("const user = yield* loadUser(id); if (user) break;"),
      `${FX}export const a = Effect.gen(function* () { while (true) { yield* takeJob(queue); } });`,
      `${FX}export const a = Effect.gen(function* () { for (const user of yield* loadUsers(ids)) { log(user); } });`,
    ],
    { yieldInLoop: [loop("yield* loadUser(id);"), loop("const user = yield* repo.find(id).pipe(Effect.orDie);")] },
  ),
);
tester.run("effect-error-channel (without its options)", getRule("effect-error-channel"), {
  valid: [
    loop("yield* loadUser(id);"),
    `${FX}export const a = Effect.forEach(ids, load, { concurrency: "unbounded" });`,
  ],
  invalid: [],
});
tester.run(
  "effect-error-channel (checkUnboundedConcurrency)",
  getRule("effect-error-channel"),
  withOptions(
    [{ checkUnboundedConcurrency: true }],
    [`${FX}export const a = Effect.forEach(ids, load, { concurrency: 4 });`],
    {
      unboundedConcurrency: [
        `${FX}export const a = Effect.forEach(ids, load, { concurrency: "unbounded" });`,
        `${FX}export const a = Effect.all([loadA, loadB], { concurrency: "unbounded" });`,
      ],
    },
  ),
);

const box = (classes: string): string => `export const Box = () => <div className="${classes}" />;`;
tester.run(
  "no-arbitrary-values (fallbacks)",
  getRule("no-arbitrary-values"),
  byDefault(
    [
      box("w-[var(--x)]"),
      box("w-[var(--x,0px)]"),
      box("w-[var(--x,var(--y))]"),
      box("w-[var(--x,--spacing(4))]"),
      box("[--gap:var(--x,var(--y))]"),
      box("[--turn:200ms]"),
    ],
    {
      arbitraryValue: [box("w-[var(--x,13px)]"), box("w-[var(--x,var(--y,1.5rem))]"), box("[--gap:var(--x,13px)]")],
    },
  ),
);
tester.run(
  "no-arbitrary-values (checkCustomProperties)",
  getRule("no-arbitrary-values"),
  withOptions(
    [{ checkCustomProperties: true }],
    [
      box("[--card-spacing:--spacing(5)]"),
      box("[--gap2:var(--gap)]"),
      box("[--gap:0px]"),
      box("[--bar:calc(--spacing(16)+env(safe-area-inset-bottom))]"),
    ],
    { arbitraryValue: [box("[--turn:200ms]"), box("[--columns:3]"), box("[--tone:#fff]"), box("[--gap:13px]")] },
  ),
);

const reason = "The map needs a fixed height before it loads";
const allowValue = (file: string, why = reason) => [{ allow: [{ file, value: "h-[347px]", reason: why }] }];
tester.run("no-arbitrary-values (allow, per file)", getRule("no-arbitrary-values"), {
  valid: [{ code: box("h-[347px]"), filename: here("src/map.tsx"), options: allowValue("src/map.tsx") }],
  invalid: [
    {
      code: box("h-[348px]"),
      filename: here("src/map.tsx"),
      options: allowValue("src/map.tsx"),
      errors: [{ messageId: "arbitraryValue" }],
    },
    {
      code: box("h-[347px]"),
      filename: here("src/other.tsx"),
      options: allowValue("src/map.tsx"),
      errors: [{ messageId: "arbitraryValue" }],
    },
    {
      // Filler is no reason.
      code: box("h-[347px]"),
      filename: here("src/map.tsx"),
      options: allowValue("src/map.tsx", "aaaaaaaaaaaa"),
      errors: [{ messageId: "arbitraryValue" }],
    },
  ],
});

tester.run(
  "no-inline-styles (a style that no component got)",
  getRule("no-inline-styles"),
  byDefault(
    [
      "const Row = ({ style }: Props) => <p style={style} />;",
      "export default ({ style }: Props) => <p style={style} />;",
      "const list = <List row={({ style }) => <p style={style} />} />;",
      "const Row = memo(({ style }: Props) => <p style={style} />);",
    ],
    {
      dynamicStyle: [
        "const row = ({ style }: Item) => <p style={style} />;",
        "function row({ style: own }: Item) { return <p style={own} />; }",
        "const row = (style: CSSProperties) => <p style={style} />;",
      ],
    },
  ),
);
tester.run(
  'no-inline-styles (allowForwarded: "own")',
  getRule("no-inline-styles"),
  withOptions(
    [{ allowForwarded: "own" }],
    [
      "const Row = ({ style }: Props) => <p style={style} />;",
      "const Row = ({ style: own }: Props) => <p style={{ ...own }} />;",
      "const Row = (props: Props) => { const { style } = props; return <p style={style} />; };",
    ],
    {
      forwardedStyle: [
        "const Row = (props: Props) => <p style={props.style} />;",
        "const Row = ({ isOn, ...rest }: Props) => <p style={rest.style} />;",
      ],
      dynamicStyle: ["const Row = ({ item }: Props) => <p style={item.style} />;"],
    },
  ),
);
const allowKey = [{ allow: [{ file: "src/map.tsx", key: "height", reason }] }];
tester.run("no-inline-styles (allow, per file)", getRule("no-inline-styles"), {
  valid: [{ code: "const a = <i style={{ height }} />;", filename: here("src/map.tsx"), options: allowKey }],
  invalid: [
    {
      code: "const a = <i style={{ width }} />;",
      filename: here("src/map.tsx"),
      options: allowKey,
      errors: [{ messageId: "inlineStyle" }],
    },
    {
      code: "const a = <i style={{ height }} />;",
      filename: here("src/other.tsx"),
      options: allowKey,
      errors: [{ messageId: "inlineStyle" }],
    },
  ],
});

const journey = "/repo/e2e/checkout.spec.ts";
const answer = "(route) => route.fulfill({ json: [] })";
ts.run(
  "no-mocked-api-in-journeys (patterns and faults)",
  getRule("no-mocked-api-in-journeys"),
  byDefault(
    [
      `page.route(/\\/apifox\\b/, ${answer});`,
      `page.route(/\\/(?:assets|fonts)$/, ${answer});`,
      `page.route(new RegExp("^https://pay\\\\.example\\\\.com/api/"), ${answer});`,
      `page.route(new RegExp(source), ${answer});`,
      'for (const status of [500, 503]) await page.route("**/api/orders", (route) => route.fulfill({ status }));',
      'for (const fault of FAULTS) await page.route("**/api/orders", (route) => route.fulfill({ status: fault.status }));',
      'const status = 500; await page.route("**/api/orders", (route) => route.fulfill({ status }));',
    ],
    {
      mockedApi: [
        `page.route(/\\/api\\b/, ${answer});`,
        `page.route(/\\/api(?:\\/|$)/, ${answer});`,
        `page.route(new RegExp("/api/"), ${answer});`,
        `page.route(RegExp("\\\\/api\\\\b"), ${answer});`,
        'const status = 200; await page.route("**/api/orders", (route) => route.fulfill({ status }));',
      ],
    },
    journey,
  ),
);
ts.run(
  "no-mocked-api-in-journeys (apiPrefixes as patterns)",
  getRule("no-mocked-api-in-journeys"),
  withOptions(
    [{ apiPrefixes: ["/(?:orders|accounts)\\b", "^/users", "**/rpc/*"] }],
    [
      `page.route("**/invoices", ${answer});`,
      `page.route("**/app/users", ${answer});`,
      `page.route("https://example.com/orders/1", ${answer});`,
      `page.route("**/orders/logo.png", ${answer});`,
      `page.route("/orders/client.js", ${answer});`,
    ],
    {
      mockedApi: [
        `page.route("**/orders", ${answer});`,
        `page.route("**/accounts/7", ${answer});`,
        `page.route("**/users", ${answer});`,
        `page.route("http://localhost:3000/orders/1", ${answer});`,
        `page.route("**/rpc/*", ${answer});`,
      ],
    },
    journey,
  ),
);
ts.run(
  "no-mocked-api-in-journeys (apiPrefixes globs, invalid regex, and explicit host)",
  getRule("no-mocked-api-in-journeys"),
  withOptions(
    [{ apiPrefixes: ["/rpc/*", "[unclosed", "https://api.partner.example/orders/"] }],
    [
      `page.route("**/rpc", ${answer});`,
      `page.route("https://other.example/rpc/*", ${answer});`,
      `page.route("https://api.partner.example/orders/logo.png", ${answer});`,
    ],
    {
      mockedApi: [
        `page.route("**/rpc/*", ${answer});`,
        `page.route("**/[unclosed/items", ${answer});`,
        `page.route("https://api.partner.example/orders/1", ${answer});`,
      ],
    },
    journey,
  ),
);

ts.run(
  "no-module-state (phone)",
  getRule("no-module-state"),
  byDefault([], {
    grows: ["const seen = new Set<string>(); export function save(phone: string) { seen.add(phone); }"],
  }),
);
ts.run(
  "no-module-state (strict)",
  getRule("no-module-state"),
  withOptions(
    [
      {
        strict: true,
        allowedClasses: ["Hono", "Intl.NumberFormat"],
        allowedGlobalWrites: ["__registry"],
      },
    ],
    [
      "const app = new Hono();",
      "export function first(self) { self.version = 1; }",
      'const count = new Intl.NumberFormat("en");',
      'const PLANS = new Map([["free", 1]]); export const price = (plan: string) => PLANS.get(plan);',
      "const rows: string[] = []; rows.push('a'); export const all = () => rows.map(String);",
      "const rows = []; export const all = () => { const rows = []; rows.push(1); return rows; };",
      "export function load() { let count = 0; count += 1; return new Client(count); }",
      "globalThis.__registry = {};",
      '(globalThis.__registry ??= {}).orders = "ready";',
      "export const KINDS: ReadonlySet<string> = new Set(['a']);",
      "declare let version: string;",
      "const USER_REPO = { delete: (id: string) => removeRow(id) }; export const remove = (id: string) => USER_REPO.delete(id);",
      "const OPS = { add: (a: number, b: number) => a + b }; export const sum = (a: number, b: number) => OPS.add(a, b);",
    ],
    {
      moduleVariable: ["let count = 0;", "export let current: string | undefined;", "var total = 1;"],
      classInstance: ["const client = new Client();", "export const cache = new LRU({ max: 5 });"],
      mutatedState: [
        "const rows: string[] = []; export function add(row: string) { rows.push(row); }",
        "const state = { rows: [] as string[] }; export const add = (x: string) => { state.rows.push(x); };",
        "const config = { flags: { isOn: false } }; export const turnOn = () => { config.flags.isOn = true; };",
        "const counts = { done: 0 }; export const done = () => { counts.done++; };",
        "const byId = {}; export const drop = (id: string) => { delete byId[id]; };",
        "const settings = {}; export const apply = (more: object) => { Object.assign(settings, more); };",
        "const known = new WeakMap(); export const keep = (key: object) => known.set(key, 1);",
      ],
      exportedCollection: ["export const KINDS = new Set(['a']);", "const KINDS = new Map(); export { KINDS };"],
      globalWrite: [
        "globalThis.version = 1;",
        'globalThis["version"] = 1;',
        "export const set = () => { global.version = 1; };",
        "self.version = 1;",
      ],
      // The check that runs without `strict` says more, and one report is enough.
      callData: ["let user = null; export function handle(req) { user = req.user; }"],
    },
  ),
);

const testOf = (body: string): string => `test("saves", () => { ${body} });`;
ts.run(
  "no-unfailable-test (strictMatchers)",
  getRule("no-unfailable-test"),
  withOptions(
    [{ strictMatchers: true }],
    [
      "expect(save(1)).toBeDefined(); expect(save(1)).toBe(2);",
      "expect(find(1)).not.toBeDefined();",
      "expect(send).not.toHaveBeenCalled();",
      "expect(rows()).toHaveLength(2);",
      "expect(rows().length).toBeGreaterThan(3);",
      'let mode = "none"; save(() => { mode = "saved"; }); expect(mode).toBe("saved");',
      'expect(user()).toHaveProperty("name", "Ana");',
      "expect(a() === b()).toBeTruthy();",
      "expect(parse(x)).toBe(parse(x));",
      "expect(user()).toMatchObject({ name: 'Ana' });",
    ].map(testOf),
    {
      weakMatchers: [
        "expect(save(1)).toBeDefined();",
        "expect(save(1)).toBeFalsy();",
        "expect(save(1)).toBeInstanceOf(Order);",
        'expect(save(1)).toBeTypeOf("object");',
        "expect(send).toHaveBeenCalled();",
        "expect(() => save(1)).not.toThrow();",
        "expect(save(1)).not.toBeUndefined();",
        "expect(save(1)).not.toBeNull();",
        'expect(save(1)).toHaveProperty("id");',
        "expect(rows()).not.toHaveLength(0);",
        "expect(user()).toMatchObject({});",
        "expect(user()).toEqual(expect.anything());",
        "expect(user()).toStrictEqual(expect.any(Object));",
        "expect(rows().length).toBeGreaterThan(0);",
        'const mode = "none"; expect(mode).toEqual("none");',
        "expect(rows().size).toBeGreaterThanOrEqual(1);",
        "expect(parse(x)).toEqual(parse(x));",
        "expect(load()).resolves.toBeDefined();",
        "expect(load()).resolves.not.toBeNull();",
        "expect(save(1)).toBeDefined(); expect(save(2)).toBeTruthy();",
      ].map(testOf),
    },
  ),
);
ts.run(
  "no-unfailable-test (checkEmptyEvery)",
  getRule("no-unfailable-test"),
  withOptions(
    [{ checkEmptyEvery: true }],
    [
      "const rows = load(); expect(rows).toHaveLength(2); expect(rows.every(isOpen)).toBe(true);",
      "const rows = load(); expect(rows.length).toBeGreaterThan(0); expect(rows.every(isOpen)).toBe(true);",
      "const rows = load(); expect(rows.length > 0 && rows.every(isOpen)).toBe(true);",
      "const rows = load(); if (rows.length === 0) throw new Error('none'); expect(rows.every(isOpen)).toBe(true);",
      "const kinds = ['a', 'b']; expect(kinds.every(isKind)).toBe(true);",
      "expect(['a', 'b'].every(isKind)).toBe(true);",
      "expect(load().every(isOpen)).toBe(false);",
      "expect(load().every(isOpen)).not.toBe(true);",
      "expect(load().some(isOpen)).toBe(true);",
    ].map(testOf),
    {
      emptyEvery: [
        "expect(load().every(isOpen)).toBe(true);",
        "const rows = load(); expect(rows.every(isOpen)).toEqual(true);",
        "const rows = load(); expect([...rows].every(isOpen)).toBeTruthy();",
        "const rows = load(); expect(rows.values().every(isOpen)).not.toBe(false);",
        "expect.poll(() => load().every(isOpen)).toBe(true);",
        "const rows = load(); expect(rows).not.toHaveLength(1000); expect(rows.every(isOpen)).toBe(true);",
        "expect([].every(isOpen)).toBe(true);",
      ].map(testOf),
    },
  ),
);
const LIMITS = 'import { LIMITS, VERSION } from "../src/limits.ts";\n';
ts.run("no-unfailable-test (allowPinnedConstants)", getRule("no-unfailable-test"), {
  valid: [
    'expect(LIMITS).toEqual({ free: 3 }); expect(limitOf("free")).toBe(LIMITS.free);',
    'expect(VERSION).toBe("v2"); expect(read()).toBe(1);',
    'expect(VERSION).toBe("v2"); expect(LIMITS.free).toBe(3);',
    'expect(VERSION).toBe("v2"); assertCurrent(LIMITS);',
  ]
    .map((body) => `${LIMITS}${testOf(body)}`)
    // Whoever calls the helper may check more.
    .concat(`${LIMITS}export const pinned = () => { expect(VERSION).toBe("v2"); };`)
    .map((code) => ({ code, options: [{ allowPinnedConstants: true }] })),
  invalid: [
    { code: `${LIMITS}${testOf('expect(VERSION).toBe("v2");')}`, errors: [{ messageId: "restated" }] },
    // Nothing else in the test can fail.
    ...[
      'expect(VERSION).toBe("v2");',
      "expect(LIMITS).toEqual({ free: 3 });",
      'expect.assertions(1); console.log("v2"); expect(VERSION).toBe("v2");',
    ].map((body) => ({
      code: `${LIMITS}${testOf(body)}`,
      options: [{ allowPinnedConstants: true }],
      errors: [{ messageId: "restated" }],
    })),
    {
      code: testOf("expect(1).toBe(1);"),
      options: [{ allowPinnedConstants: true }],
      errors: [{ messageId: "constant" }],
    },
  ],
});

const root = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-parity-")));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
const REFUSES =
  'it("refuses a stranger", async () => { expect((await app.request("/orders/7/refund")).status).toBe(401); });';
for (const [file, text] of Object.entries({
  "api/src/routes/empty.security.test.ts": "",
  "api/src/routes/comment.security.test.ts":
    '// it("refuses", () => {})\n/* test("x", () => {}) */\nimport { it } from "vitest";',
  "api/src/routes/skipped.security.test.ts":
    'describe("orders", () => { it.todo("refuses"); test.skip("x", () => {}); });',
  "api/src/routes/orders.security.test.ts": REFUSES,
  "api/src/routes/basepath.security.test.ts":
    'it("refuses", async () => { await app.request("/orders"); await app.request("/orders/refund"); });',
  "api/src/routes/each.security.test.ts": "test.each(callers)('%s', refuse);",
  "api/src/routes/suite.security.test.ts": 'securitySuite(app, "/suite");',
})) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text, "utf8");
}
const api = (file: string): string => join(root, "api/src/routes", file);
const handler = "export const handler = () => true;";
const scoped = { routesDir: "api/src/routes" };
ts.run("require-route-security-test (a test file without a test)", getRule("require-route-security-test"), {
  valid: [
    { code: handler, filename: api("orders.ts") },
    { code: handler, filename: api("each.ts") },
    { code: handler, filename: api("suite.ts") },
    // A page's route has no caller to refuse, and `routesDir` says where the server keeps its own.
    { code: handler, filename: join(root, "web/src/routes/orders.tsx"), options: [scoped] },
  ],
  invalid: [
    ...["empty.ts", "comment.ts", "skipped.ts"].map((file) => ({
      code: handler,
      filename: api(file),
      errors: [{ messageId: "emptySecurityTest" }],
    })),
    {
      code: handler,
      filename: api("missing.ts"),
      options: [scoped],
      errors: [{ messageId: "missingSecurityTest" }],
    },
  ],
});
const endpoint = { requireEndpoint: true };
ts.run("require-route-security-test (requireEndpoint)", getRule("require-route-security-test"), {
  valid: [
    ...[
      'app.post("/orders/:id/refund", refund);',
      'export const route = createRoute({ method: "post", path: "/orders/{id}/refund" });',
      'const app = new Hono().basePath("/orders"); app.post("/:id/refund", refund);',
      'app.post("/", create); app.use("/admin", check); cache.get("/key");',
    ].map((code) => ({ code, filename: api("orders.ts"), options: [endpoint] })),
    ...[
      'const app = new Hono().basePath("/orders"); app.post("/", create);',
      'const app = new Hono().basePath("/orders/"); app.post("/refund", refund);',
      'const app = new Hono().basePath("/orders"); export const route = createRoute({ method: "post", path: "refund" });',
    ].map((code) => ({ code, filename: api("basepath.ts"), options: [endpoint] })),
  ],
  invalid: [
    'app.post("/orders/:id/cancel", cancel);',
    'export const route = createRoute({ method: "post", path: "/invoices/{id}" });',
    'const app = new Hono().basePath("/invoices"); app.post("/", create);',
  ].map((code) => ({
    code,
    filename: api("orders.ts"),
    options: [endpoint],
    errors: [{ messageId: "missingEndpoint" }],
  })),
});
ts.run("require-route-security-test (forbidIndexRoutes)", getRule("require-route-security-test"), {
  valid: [
    { code: 'app.get("/orders", list);', filename: api("index.ts") },
    {
      code: 'export const app = new Hono().use("*", check).route("/orders", orders);',
      filename: api("index.ts"),
      options: [{ forbidIndexRoutes: true }],
    },
    {
      code: 'app.get("/orders", list);',
      filename: join(root, "api/src/index.ts"),
      options: [{ forbidIndexRoutes: true }],
    },
  ],
  invalid: ['app.get("/orders", list);', 'const route = createRoute({ method: "get", path: "/orders" });'].map(
    (code) => ({
      code,
      filename: api("admin/index.ts"),
      options: [{ forbidIndexRoutes: true }],
      errors: [{ messageId: "indexRoute" }],
    }),
  ),
});

const drizzle = 'import { eq, sql } from "drizzle-orm";\nimport { users, rowid } from "./schema.ts";\n';
ts.run(
  "require-select-columns (literalColumns)",
  getRule("require-select-columns"),
  withOptions(
    [{ literalColumns: true }],
    [
      `${drizzle}export const load = () => db.select({ id: users.id, name: users.name }).from(users);`,
      `${drizzle}export const load = () => db.select({ rowid, user: { id: users.id } }).from(users);`,
      `${drizzle}const total = sql\`count(*)\`; export const load = () => db.select({ total }).from(users);`,
      `${drizzle}export const add = () => db.insert(users).values(row).returning({ id: users.id });`,
      "export const pick = (columns) => menu.select(columns);",
    ],
    {
      literalColumns: [
        `${drizzle}export const load = (columns) => db.select(columns).from(users);`,
        `${drizzle}export const load = () => db.selectDistinctOn([users.id], columns).from(users);`,
        `${drizzle}export const load = () => db.select({ ...columns }).from(users);`,
        `${drizzle}export const load = () => db.select(getColumns(users)).from(users);`,
        `${drizzle}const own = { id: users.id }; export const load = () => db.select({ user: own }).from(users);`,
        `${drizzle}export const load = () => db.select({ user: { ...columns } }).from(users);`,
        `${drizzle}export const add = () => db.insert(users).values(row).returning(columns);`,
      ],
    },
  ),
);

const page = 'window.addEventListener("error", () => { console.error("page failed"); });';
tester.run("structured-logs (checkPages)", getRule("structured-logs"), {
  valid: [
    page,
    {
      code: 'window.onerror = () => { console.error({ event: "page failed" }); };',
      options: [{ checkPages: true, allowStructuredConsole: true }],
    },
    // A command prints to whoever ran it.
    { code: '#!/usr/bin/env node\nconsole.error("no such file");', options: [{ checkPages: true }] },
  ],
  invalid: [
    { code: page, options: [{ checkPages: true }], errors: [{ messageId: "noConsole" }] },
    {
      code: 'window.onerror = () => { console.error({ event: "page failed" }); };',
      options: [{ checkPages: true, allowStructuredConsole: true, requiredFields: ["requestId"] }],
      errors: [{ messageId: "missingRequiredField" }],
    },
  ],
});

const parses = "async () => userSchema.parse(await res.json())";
ts.run(
  "try-holds-only-io (helpers of this file)",
  getRule("try-holds-only-io"),
  byDefault(
    [
      `${FX}const run = (thunk) => Effect.tryPromise({ try: thunk, catch: toError }); export const a = run(() => res.json()).pipe(Effect.map((row) => userSchema.parse(row)));`,
      `${FX}const later = (task) => schedule({ task }); export const a = later(${parses});`,
      `${FX}const run = (label, thunk) => Effect.tryPromise({ try: thunk, catch: toError }); export const a = run(${parses}, () => load());`,
      `${FX}export const a = dbQuery(${parses});`,
      `${FX}const run = (thunk) => run(thunk); export const a = run(${parses});`,
    ],
    {
      parsedInTry: [
        `${FX}const run = (thunk) => Effect.tryPromise({ try: thunk, catch: toError }); export const a = run(${parses});`,
        `${FX}function run(thunk) { return Effect.tryPromise({ try: thunk, catch: toError }); } export const a = run(${parses});`,
        `${FX}const run = (thunk) => Effect.tryPromise(thunk); export const a = run(${parses});`,
        `${FX}const withClient = (query) => Effect.tryPromise({ try: async () => query(client), catch: toError }); export const a = withClient(async (db) => userSchema.parse(await db.load()));`,
        `${FX}const run = (thunk) => Effect.tryPromise({ try: thunk, catch: toError }); const first = (thunk) => run(thunk); export const a = first(${parses});`,
      ],
      nestedRunInTry: [
        `${FX}const run = (thunk) => Effect.tryPromise({ try: thunk, catch: toError }); export const a = run(() => Effect.runPromise(inner));`,
      ],
    },
  ),
);
ts.run(
  "try-holds-only-io (importedWrappers)",
  getRule("try-holds-only-io"),
  withOptions(
    [{ importedWrappers: { dbQuery: 0, readRows: 1 } }],
    [
      `${FX}export const a = dbQuery(() => load(), async () => userSchema.parse(1));`,
      `${FX}export const a = readRows("users", () => load(), userSchema);`,
    ],
    {
      parsedInTry: [
        `${FX}export const a = dbQuery(${parses});`,
        `import { readRows } from "../db.ts";\nexport const a = readRows("users", ${parses});`,
        `${FX}const first = (run) => dbQuery(run); export const a = first(${parses});`,
      ],
    },
  ),
);

const PG = 'import { Client } from "pg";\nimport Cursor from "pg-cursor";\n';
ts.run(
  "no-raw-sql-sinks (requireStaticDriverText)",
  getRule("no-raw-sql-sinks"),
  withOptions(
    [{ requireStaticDriverText: true }],
    [
      `${PG}client.query("SELECT id FROM users WHERE id = $1", [id]);`,
      `${PG}const text = "SELECT id FROM users"; client.query(text);`,
      `${PG}client.query({ text: "SELECT id " + "FROM users", values: [] });`,
      `${PG}client.query(new Cursor("SELECT id FROM users"));`,
      `${PG}client.query(sql\`SELECT id FROM users WHERE id = \${id}\`);`,
      "client.query(text);",
      `${PG}client.query();`,
    ],
    {
      nonStaticText: [
        `${PG}client.query(text);`,
        `${PG}export const run = (text: string) => client.query(text, []);`,
        `${PG}client.query({ text: loadText(), values: [] });`,
        `${PG}client.query({ ...query });`,
        `${PG}client.query("SELECT id FROM " + loadName());`,
        `${PG}client.query(new Cursor(text));`,
        `import { connect } from "drizzle-orm/postgres";\nclient.cursor({ sql: text });`,
      ],
    },
  ),
);

ts.run(
  "no-type-predicates (disallowIsHelpers, instanceof and constants)",
  getRule("no-type-predicates"),
  withOptions(
    [{ disallowIsHelpers: true }],
    [
      "const isFailure = (value: unknown) => value instanceof Error;",
      'const isCall = (node: { type: string }) => node.type === "Call";',
      "function outer(current: string) { const isCurrent = (value: string) => value === current; return isCurrent; }",
      "const isFirst = (value: string) => value === names[0];",
      'const isSame = (a: string, b: string) => a === "x" || a === b;',
      'const isOpen = async (value: string) => value === "open";',
      "const isAllowed = (value: string) => store.allows(value);",
      'const sameName = (value: string) => value === "a";',
      "const seen = new Set<string>(); const isSeen = (id: string) => seen.has(id);",
      "const seen = new Set<string>([]); const isSeen = (id: string) => seen.has(id);",
      "const byId = new Map<string, number>(); const isKnown = (id: string) => byId.has(id);",
      "const cache = new LruCache(); const isCached = (id: string) => cache.has(id);",
      "const list: string[] = []; const isListed = (id: string) => list.includes(id);",
    ],
    {
      isHelper: [
        'const isReadMethod = (method: string) => method === "GET" || method === "HEAD";',
        "export const isProductionHost = (host: string) => host === hosts.production;",
        'const isListed = (name: string) => ["a", "b"].includes(name);',
        'const names = ["a", "b"]; const isSurface = (name: string) => names.some((each) => each === name);',
        'const known = new Set(["a"]); function isKnown(name: string) { return known.has(name); }',
        'const known = new Map([["a", 1]]); const isKnown = (name: string) => known.has(name);',
        "const prices = { a: 1 }; const isKey = (name: string) => name in prices;",
        "const prices = { a: 1 }; const isKey = (name: string) => Object.hasOwn(prices, name);",
        'const isOther = (kind: string) => !(kind === "a");',
        'const isError = (value: unknown) => value instanceof Error || typeof value === "string";',
      ],
    },
  ),
);

ts.run(
  "no-style-assertions (a class with an attribute)",
  getRule("no-style-assertions"),
  byDefault(['expect(code).toContain("orders.items[index]");', "expect(html).toContain('data-state=\"open\"');"], {
    styleAssertion: [
      'expect(css).toContain(".sheet[data-closing]");',
      "expect(css).toMatch(/\\.panel\\[data-open\\]/);",
      'expect(css).toContain(".menu[aria-expanded=true]");',
    ],
  }),
);

ts.run(
  "env-only-in-config (destructured from import.meta)",
  getRule("env-only-in-config"),
  byDefault(["const { url } = import.meta;", "const { env: { DEV, MODE } } = import.meta;"], {
    envAccess: [
      "const { env } = import.meta;",
      "const { env: { API_URL } } = import.meta;",
      "({ API_SECRET: secret } = c.env);",
    ],
  }),
);
ts.run(
  "env-only-in-config (secretsOnly)",
  getRule("env-only-in-config"),
  withOptions(
    [{ secretsOnly: true }],
    [
      "const port = process.env.PORT;",
      "const mode = c.env.ENVIRONMENT;",
      "const { BUCKET } = c.env;",
      'import { env } from "cloudflare:workers"; export const db = env.HYPERDRIVE;',
      'import { env } from "cloudflare:workers"; import { readConfig } from "../config.ts"; export const config = readConfig(env);',
      'import { env } from "cloudflare:workers"; export type WorkerEnv = typeof env;',
      'import { readConfig } from "../config.ts"; export const config = readConfig(c.env);',
      "const key = parsed.HMAC_KEY;",
      "const { env } = import.meta;",
      // What tells about a secret, and holds none.
      ...["KEY_ID", "HMAC_KEY_ID", "API_TOKEN_TTL", "SECRET_NAME", "KEYSPACE", "MONKEY_A"].map(
        (name) => `use(c.env.${name});`,
      ),
      'import { Settings } from "../config.ts"; export const settings = new Settings(c.env);',
    ],
    {
      envAccess: [
        // The next one, while the old one still opens the door.
        ...[
          "HMAC_KEY_A",
          "SIGNING_SECRET_B",
          "API_TOKEN_2",
          "API_TOKEN_V2",
          "API_TOKEN2",
          "API_TOKEN_OLD",
          "API_TOKEN_NEXT",
          "DB_PASSWORD_PREVIOUS",
        ].map((name) => `use(c.env.${name});`),
        "const { HMAC_KEY_B } = c.env;",
        "const key = c.env.HMAC_KEY;",
        "const key = c.env.SIGNER_KEY_PEM;",
        'import { env } from "cloudflare:workers"; export const token = env["ADMIN_TOKEN"];',
        'import { env } from "cloudflare:workers"; saveOrder(env);',
        'import { env } from "cloudflare:workers"; const copy = { ...env };',
        'import { env } from "cloudflare:workers"; const alias = env;',
        "const read = (name: string) => c.env[name];",
        "const { PAYMENT_SECRET } = c.env;",
        "const { ENVIRONMENT, ...others } = c.env;",
        "({ DB_PASSWORD: password } = c.env);",
        "const alias = c.env;",
        "saveOrder(c.env);",
        "const copy = { ...c.env };",
        "const token = process.env.API_TOKEN;",
      ],
    },
  ),
);

ts.run("reuse-intl", getRule("reuse-intl"), {
  valid: ['const count = new Intl.NumberFormat("en"); export const label = (n: number) => count.format(n);'],
  invalid: [
    {
      code: 'export const label = (n: number) => new Intl.NumberFormat("en").format(n);',
      errors: [{ messageId: "construct" }],
    },
  ],
});
ts.run(
  "reuse-intl (each way to write it)",
  getRule("reuse-intl"),
  byDefault(
    [
      'const day = new Intl.DateTimeFormat("en");',
      "const label = (n: number) => count.format(n);",
      "const list = () => new Intl.ListFormat();",
      "const local = () => new other.NumberFormat();",
      "const theirs = () => new other.Intl.NumberFormat();",
      "const { NumberFormat } = other; const a = () => new NumberFormat();",
      "const upper = (words: string) => words.toLocaleUpperCase();",
      'const { NumberFormat } = Intl; const once = new NumberFormat("en");',
    ],
    {
      construct: [
        'function format(at: Date) { return new Intl.DateTimeFormat("en").format(at); }',
        "const format = (n: number) => Intl.NumberFormat().format(n);",
        "class Label { split() { return new Intl.Segmenter().segment(text); } }",
        "const format = (n: number) => new globalThis.Intl.NumberFormat().format(n);",
        'const format = () => new Intl["NumberFormat"]();',
        "const { DateTimeFormat: Dates } = Intl; const format = (at: Date) => new Dates().format(at);",
        "const { NumberFormat } = globalThis.Intl; const format = (n: number) => NumberFormat().format(n);",
      ],
      inline: [
        "const text = total.toLocaleString();",
        'const text = (at: Date) => at.toLocaleDateString("en");',
        "const text = (at: Date) => at?.toLocaleTimeString();",
        'const text = (n: number) => n["toLocaleString"]();',
      ],
    },
  ),
);
const FORMATTERS = [{ formatterModules: ["src/formatters.ts"] }];
const perLocale = "export const numbers = (locale: string) => new Intl.NumberFormat(locale);";
ts.run("reuse-intl (formatterModules)", getRule("reuse-intl"), {
  valid: [
    { code: perLocale, filename: here("src/formatters.ts"), options: FORMATTERS },
    {
      code: 'export const numbers = (style: string) => new Intl.NumberFormat("en", { style });',
      filename: here("src/formatters.ts"),
      options: FORMATTERS,
    },
    {
      code: 'const LOCALES = { en: "en-US" }; export const numbers = (en: keyof typeof LOCALES) => new Intl.NumberFormat(LOCALES[en]);',
      filename: here("src/formatters.ts"),
      options: FORMATTERS,
    },
  ],
  invalid: [
    { code: perLocale, filename: here("src/orders.ts"), options: FORMATTERS, errors: [{ messageId: "construct" }] },
    {
      code: 'export const numbers = () => new Intl.NumberFormat("en");',
      filename: here("src/formatters.ts"),
      options: FORMATTERS,
      errors: [{ messageId: "construct" }],
    },
    {
      code: 'export const numbers = (style: string) => new Intl.NumberFormat("en", { style: "currency" });',
      filename: here("src/formatters.ts"),
      options: FORMATTERS,
      errors: [{ messageId: "construct" }],
    },
    {
      code: 'const LOCALES = { en: "en-US" }; export const numbers = (en: string) => new Intl.NumberFormat(LOCALES.en);',
      filename: here("src/formatters.ts"),
      options: FORMATTERS,
      errors: [{ messageId: "construct" }],
    },
  ],
});

tester.run("isolate-names", getRule("isolate-names"), {
  valid: [{ code: "const a = <p>שלום <bdi>{customerName}</bdi></p>;", options: [{ names: ["customerName"] }] }],
  invalid: [
    {
      code: "const a = <p>שלום {customerName}</p>;",
      options: [{ names: ["customerName"] }],
      errors: [{ messageId: "bare", data: { name: "customerName" } }],
    },
  ],
});
tester.run(
  "isolate-names (each way to write it)",
  getRule("isolate-names"),
  withOptions(
    [{ names: ["customerName", "name", "labelOf"], isolators: ["isolated"] }],
    [
      "const a = `שלום ${isolated(customerName)}`;",
      "const a = `שלום ${isolated(user.name.trim())}`;",
      "const a = `Hello ${customerName}`;",
      "const a = `שלום ${count}`;",
      "const a = html`שלום ${customerName}`;",
      "const a = `שלום \\u2068${customerName}\\u2069`;",
      'const LABELS = { open: { name: "פתוח" } } as const; const a = `מצב ${LABELS.open.name}`;',
      "const a = <p>שלום <bdi>{customerName}</bdi></p>;",
      "const a = <p>שלום {name && <bdi>{name}</bdi>}</p>;",
      "const a = <p>{customerName}</p>;",
      "const a = <p>Hello {customerName}</p>;",
      "const a = <p>שלום {/* later */}</p>;",
    ],
    {
      bare: [
        "const a = `שלום ${customerName}`;",
        "const a = `مرحبا ${customerName}`;",
        "const a = `\\u05e9\\u05dc\\u05d5\\u05dd ${customerName}`;",
        "const a = `שלום ${user.name}`;",
        'const a = `שלום ${user["name"]}`;',
        "const a = `שלום ${user.name.trim()}`;",
        'const a = `שלום ${customerName || "אורח"}`;',
        "const a = `שלום ${String(customerName)}`;",
        "const a = `שלום ${isShort ? user.id : user.name}`;",
        "const a = `שלום ${labelOf(row)}`;",
        "const a = `שלום ${wrap(name)}, ${name}`;",
        "const f = (user) => { const page = { name: user.name }; return `אל ${page.name}`; };",
        "const a = <p>שלום {customerName}</p>;",
        "const a = <>مرحبا {user.name}</>;",
        'const a = <p>{"שלום "}{customerName}</p>;',
        "const a = <bdi>שלום {customerName}</bdi>;",
      ],
    },
  ),
);
tester.run("isolate-names (without names)", getRule("isolate-names"), {
  valid: ["const a = `שלום ${customerName}`;"],
  invalid: [],
});

ts.run("no-pooled-session-state", getRule("no-pooled-session-state"), {
  valid: ["await tx.execute(sql`SET LOCAL statement_timeout = 5000`);"],
  invalid: [
    { code: "await db.execute(sql`SET statement_timeout = 5000`);", errors: [{ messageId: "sessionSetting" }] },
  ],
});
ts.run(
  "no-pooled-session-state (each way to write it)",
  getRule("no-pooled-session-state"),
  byDefault(
    [
      'client.query("SET LOCAL statement_timeout = 5000");',
      'client.query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");',
      "db.execute(sql`select set_config('app.org_id', ${orgId}, true)`);",
      "db.execute(sql`select set_config('app.org_id', ${orgId}, ${true})`);",
      "db.execute(sql`select pg_advisory_xact_lock(${key})`);",
      'client.query("UPDATE users SET name = $1 WHERE id = $2", [name, id]);',
      "client.query(\"SELECT '-- SET ROLE reader'\");",
      'client.query("NOTIFY orders");',
      'log("SET role = admin");',
      'const title = "LISTEN to this";',
      "db.execute(sql`create function f() returns void set search_path = '' as $$ $$`);",
      'emitter.query({ text: "listening posts" });',
    ],
    {
      sessionSetting: [
        'client.query("SET statement_timeout = 5000");',
        'client.query({ text: "SET search_path TO orders" });',
        'const text = "SET SESSION ROLE reader"; client.query(text);',
        'client.query("SET ROLE reader");',
        "db.execute(sql`BEGIN; set app.org_id = ${orgId}`);",
        "client.query(\"-- first\\nSET TIME ZONE 'UTC'\");",
        "client.query(\"SELECT 'a--b'; SET ROLE reader\");",
        "client.query(\"SELECT 'it''s--here'; SET ROLE reader\");",
        "db.execute(sql.raw(`SET ${name} = 1`));",
      ],
      sessionConfig: [
        "db.execute(sql`select set_config('app.org_id', ${orgId}, false)`);",
        "db.execute(sql`select set_config('app.org_id', ${orgId}, ${false})`);",
        "const isLocal = false; db.execute(sql`select set_config('app.org_id', ${orgId}, ${isLocal})`);",
        "client.query(\"select set_config('a', concat('b', $1), 'f')\", [id]);",
        "client.query(\"SELECT set_config('app.note', 'a--b', false)\");",
      ],
      sessionLock: [
        "db.execute(sql`select pg_advisory_lock(${key})`);",
        'client.query("SELECT pg_try_advisory_lock($1)", [key]);',
        'client.query("SELECT pg_advisory_unlock_all()");',
      ],
      sessionListen: ['client.query("LISTEN orders");', "prisma.$executeRawUnsafe('UNLISTEN *');"],
    },
  ),
);

describe("allowedInFile", () => {
  it("computes config-relative paths once per file across all allow entries", () => {
    let cwdReads = 0;
    const context = {
      filename: here("src/map.tsx"),
      get cwd(): string {
        cwdReads += 1;
        return process.cwd();
      },
    } as Parameters<typeof allowedInFile>[0];

    expect(allowedInFile(context, [], "key")).toEqual(new Set());
    expect(cwdReads).toBe(0);

    const matched = allowedInFile(
      context,
      [
        { file: "src/a.tsx", key: "width", reason },
        { file: "src/b.tsx", key: "margin", reason },
        { file: "src/map.tsx", key: "height", reason },
      ],
      "key",
    );
    expect(matched).toEqual(new Set(["height"]));
    // configRelativePaths reads context.cwd twice in one call; repeating it per entry would read 6 times.
    expect(cwdReads).toBe(2);
  });
});
