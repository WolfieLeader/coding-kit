import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** Bugs that a narrower rule must still find, next to the same code with the fix that the rule's message names. */
function run(rule: string, messageId: string, bugs: readonly string[], fixed: readonly string[]): void {
  const found = plugin.rules[rule];
  if (found === undefined) throw new Error(`missing rule: ${rule}`);
  tester.run(`${rule} (what a request sends)`, found as unknown as Parameters<RuleTester["run"]>[1], {
    valid: [...fixed],
    invalid: bugs.map((code) => ({ code, errors: [{ messageId }] })),
  });
}

const order = (sort: string): string => `await pool.query(\`SELECT id FROM users ORDER BY \${${sort}}\`);`;

run(
  "no-raw-sql-sinks",
  "interpolatedSql",
  [
    // The ways to read a request.
    `const { body } = req; ${order("body.sort")}`,
    `const { sort } = req.query; ${order("sort")}`,
    `const store = await cookies(); ${order('store.get("sort")')}`,
    order('getCookie(c, "sort")'),
    order("JSON.parse(await c.req.text()).sort"),
    `const [body] = await Promise.all([c.req.json(), load(c)]); ${order("body.sort")}`,
    // The schema in this file takes any text.
    `const Query = z.object({ sort: z.string() }); app.get("/", zValidator("query", Query), async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    // An enum for one field says nothing about the next.
    `const Query = z.object({ dir: z.enum(["asc", "desc"]), sort: z.string() }); app.get("/", zValidator("query", Query), async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    `app.get("/", zValidator("query", z.object({ dir: z.enum(["asc", "desc"]), sort: z.string() })), async (c) => { const query = c.req.valid("query"); ${order("query.sort")} });`,
    // The schema is in another file, so nothing here shows that it lists the texts.
    `import { Query } from "./query"; app.get("/", zValidator("query", Query), async (c) => { ${order('c.req.valid("query").sort')} });`,
    `app.openapi(listUsers, async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    `app.openapi(createRoute({ request: { body: jsonContent(z.object({ sort: z.string() }), "Sort") } }), async (c) => { ${order('c.req.valid("json").sort')} });`,
    `app.openapi(createRoute({ request: { body: jsonContent(Body, "Sort") } }), async (c) => { ${order('c.req.valid("json").sort')} });`,
    // What a client sends to a server function, a procedure, a tool or a cloud function.
    `const list = createServerFn().validator(z.object({ sort: z.string() })).handler(async ({ data }) => { ${order("data.sort")} });`,
    `const list = createServerFn().validator(Query).middleware([auth]).handler(async (ctx) => { ${order("ctx.data.sort")} });`,
    `const list = createServerFn().validator(Query).handler(async ({ data: { sort } }) => { ${order("sort")} });`,
    // "date" is a part of these names, and says nothing about what they take.
    `import { updateSort } from "./sort"; const list = createServerFn().validator(z.object({ sort: updateSort })).handler(async ({ data }) => { ${order("data.sort")} });`,
    `const list = createServerFn().validator(z.object({ sort: z.custom<Candidate>() })).handler(async ({ data }) => { ${order("data.sort")} });`,
    `const router = t.router({ list: t.procedure.input(z.object({ sort: z.string() })).query(async ({ input }) => { ${order("input.sort")} }) });`,
    `server.registerTool("list", { inputSchema: { sort: z.string() } }, async ({ sort }) => { ${order("sort")} });`,
    `export const handler = async (event) => { ${order("event.queryStringParameters.sort")} };`,
    `export const handler = async (event: APIGatewayProxyEventV2) => { const { sort } = JSON.parse(event.body ?? "{}"); ${order("sort")} };`,
    // Nothing checked the type that the code claims.
    "const { limit }: { limit: number } = await req.json(); await pool.query(`SELECT id FROM users LIMIT ${limit}`);",
    // No helper for HTML, and no strip that keeps quotes, makes a value safe in SQL.
    "await pool.query(`SELECT id FROM users WHERE name = '${escapeHtml(req.query.name)}'`);",
    order('req.query.sort.replace(/[^\\x20-\\x7E]/g, "")'),
    `const build = (q: string) => ({ sort: q, params: [1] }); const { sort } = build(req.query.q); ${order("sort")}`,
    `const build = (q: string) => ({ sort: q, dir: "asc" }); const { dir, sort } = build(req.query.q); await pool.query(\`SELECT id FROM users ORDER BY \${dir} \${sort}\`);`,
    // One part is escaped, and the same value goes in again as it is.
    `const { sort } = req.query; ${order("quoteIdent(sort) + sort")}`,
    `const { sort } = req.query; ${order('sort.replace(/[^\\w]/g, "") + sort')}`,
    `const count = (text: string): number => text.length; export const find = (sort: string) => { const n: number = count(sort); return pool.query(\`SELECT id FROM users ORDER BY \${n}, \${sort}\`); };`,
    // The check comes too late, or is about another value.
    `const { sort } = req.query; ${order("sort")} if (!COLUMNS.includes(sort)) return;`,
    `const { sort, dir } = req.query; if (!COLUMNS.includes(dir)) return; ${order("sort")}`,
    `const { sort } = req.query; if (!COLUMNS.includes(sort)) log(sort); ${order("sort")}`,
  ],
  [
    `const { sort } = req.query; const column = COLUMNS.includes(sort) ? sort : "name"; ${order("column")}`,
    `const { sort } = req.query; if (!COLUMNS.includes(sort)) return; ${order("sort")}`,
    `const { sort } = req.query; if (!sort || !COLUMNS.has(sort)) throw new Error("sort"); ${order("sort")}`,
    `const { sort } = req.query; if (COLUMNS.has(sort)) { ${order("sort")} }`,
    `const Query = z.object({ sort: z.enum(["name", "age"]) }); app.get("/", zValidator("query", Query), async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    `app.get("/", zValidator("query", z.object({ name: z.string(), sort: z.enum(["name", "age"]) })), async (c) => { const query = c.req.valid("query"); ${order("query.sort")} });`,
    `const list = createServerFn().validator(z.object({ name: z.string(), sort: z.enum(["name", "age"]) })).handler(async ({ data }) => { ${order("data.sort")} });`,
    `const listUsers = createRoute({ method: "get", path: "/", request: { query: z.object({ sort: z.enum(["name", "age"]) }) } }); app.openapi(listUsers, async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    `const list = createServerFn().validator(Schema.Struct({ sort: Schema.Literal("name", "age") })).handler(async ({ data }) => { ${order("data.sort")} });`,
    `const list = createServerFn().validator(object({ sort: picklist(["name", "age"]) })).handler(async ({ data }) => { ${order("data.sort")} });`,
    `const list = createServerFn().validator(z.object({ sort: z.coerce.number() })).handler(async ({ data }) => { ${order("data.sort")} });`,
    // The middleware made it, not the client.
    `const list = createServerFn().validator(Query).handler(async ({ context }) => { ${order("context.sort")} });`,
    order("quoteIdent(req.query.sort)"),
    `const build = (q: string) => ({ sort: "name", params: [q] }); const { sort } = build(req.query.q); ${order("sort")}`,
    order('req.query.sort.replace(/[^\\w]/g, "")'),
  ],
);

/** A server function whose client sends what `schema` lets through. */
const serverFn = (schema: string, use: string): string =>
  `const list = createServerFn().validator(${schema}).handler(async ({ data }) => { ${use} });`;
const listed = 'z.enum(["name", "age"])';
/** `const v0 = first; const v1 = next("v0"); …`: when each name uses the last one twice, 40 of them hide 2^40 paths. */
const chain = (first: string, next: (last: string) => string): string =>
  Array.from({ length: 41 }, (_, i) => `const v${i} = ${i === 0 ? first : next(`v${i - 1}`)};`).join(" ");

// What a schema lets through, read from its parts and not from its text.
run(
  "no-raw-sql-sinks",
  "interpolatedSql",
  [
    // A checked value that the code changes later.
    serverFn(`z.object({ sort: ${listed} })`, `let sort = data.sort; if (raw) sort = req.query.raw; ${order("sort")}`),
    `app.get("/", zValidator("query", z.object({ sort: ${listed} })), async (c) => { let { sort } = c.req.valid("query"); if (!sort) sort = c.req.header("x-sort"); ${order("sort")} });`,
    `app.get("/", zValidator("query", z.object({ dir: ${listed} })), async (c) => { let sort = c.req.valid("query").dir; sort += c.req.query("q"); ${order("sort")} });`,
    serverFn(
      `z.object({ cols: z.array(${listed}) })`,
      `const cols = data.cols; cols.push(req.query.x); ${order('cols.join(",")')}`,
    ),
    // One of the shapes takes text.
    serverFn(
      'z.discriminatedUnion("type", [z.object({ type: z.literal("n"), sort: z.number() }), z.object({ type: z.literal("t"), sort: z.string() })])',
      order("data.sort"),
    ),
    serverFn(`z.object({ filter: z.object({ sort: ${listed} }), sort: z.string() })`, order("data.sort")),
    serverFn(`z.object({ sort: ${listed} }).or(z.object({ sort: z.string() }))`, order("data.sort")),
    serverFn(`z.object({ sort: ${listed} }).extend({ sort: z.string() })`, order("data.sort")),
    // A literal beside free text, or beside a schema of another file.
    serverFn('z.object({ sort: z.url().or(z.literal("")) })', order("data.sort")),
    serverFn('z.object({ sort: z.union([z.email(), z.literal("")]) })', order("data.sort")),
    `import { Slug } from "./slug"; ${serverFn('z.object({ sort: z.literal("all").or(Slug) })', order("data.sort"))}`,
    `import { Sort } from "./sort"; ${serverFn("z.object({ rules: z.array(z.object({ id: z.number(), sort: Sort })) })", `for (const rule of data.rules) { ${order("rule.sort")} }`)}`,
    `import { Sort } from "./sort"; ${serverFn("z.object({ page: z.number(), sort: Sort })", `const q = { ...data }; ${order("q.sort")}`)}`,
    serverFn('Schema.Struct({ sort: Schema.Union(Schema.Literal("a"), Schema.NonEmptyString) })', order("data.sort")),
    // These names belong to the code around the schema.
    serverFn("(input: { date: string }) => ({ date: input.date })", order("data.date")),
    serverFn("(input: { page: number }) => ({ page: input.page })", order("data.page")),
    serverFn("z.object({ sort: z.url().refine((text) => Boolean(text)) })", order("data.sort")),
    `createFileRoute("/")({ validateSearch: (search) => ({ date: search.date as string }), beforeLoad: async ({ search }) => { ${order("search.date")} } });`,
    `app.get("/", validator("query", (value) => ({ date: value.date })), async (c) => { ${order('c.req.valid("query").date')} });`,
    // Names that no schema lists get through.
    serverFn(
      "z.object({ id: z.number() }).passthrough()",
      `for (const [key] of Object.entries(data)) { ${order("key")} }`,
    ),
    // AWS Lambda, by its other spellings.
    `export const handler = async (event) => { const { queryStringParameters } = event; ${order("queryStringParameters.sort")} };`,
    `export const handler = async (event) => { const { body } = event; ${order("JSON.parse(body).sort")} };`,
    `export const handler = async ({ queryStringParameters }: APIGatewayProxyEventV2) => { ${order("queryStringParameters.sort")} };`,
    `export const handler: APIGatewayProxyHandlerV2 = async (evt) => { ${order("evt.queryStringParameters.sort")} };`,
    `export const handler = async (event) => { ${order("event.multiValueQueryStringParameters.sort[0]")} };`,
    `server.tool("list", { sort: z.string() }, async ({ sort }) => { ${order("sort")} });`,
    // A handler by its name, and inside a wrapper.
    `const run = async ({ data }) => { ${order("data.sort")} }; const list = createServerFn().validator(Query).handler(run);`,
    `async function run({ input }) { ${order("input.sort")} } export const users = router({ list: publicProcedure.input(Query).query(run) });`,
    `const list = createServerFn().validator(Query).handler(withAuth(async ({ data }) => { ${order("data.sort")} }));`,
    `const run = async ({ sort }) => { ${order("sort")} }; server.registerTool("list", { inputSchema: Query }, traced(run));`,
    // ArkType writes a schema as text.
    ...["string", "string > 1", "string | number", "string.date", "'name' | string", "Sort"].map((sort) =>
      serverFn(`type({ sort: "${sort}" })`, order("data.sort")),
    ),
  ],
  [
    // The list is in this file, under a name.
    ...["Sort.optional()", 'Sort.default("name")', "z.optional(Sort)"].map(
      (sort) => `const Sort = ${listed}; ${serverFn(`z.object({ sort: ${sort} })`, order("data.sort"))}`,
    ),
    `const Sort = ${listed}; ${serverFn("z.object({ cols: z.array(Sort) })", order('data.cols.join(",")'))}`,
    ...[
      "Base.extend({ page: z.number() })",
      "Base.partial()",
      "z.object({ name: z.string() }).merge(Base)",
      "z.object({ name: z.string(), ...Base.shape })",
      "(input: unknown) => Base.parse(input)",
      "zodValidator(Base)",
      "Schema.standardSchemaV1(Base)",
    ].map((schema) => `const Base = z.object({ sort: ${listed} }); ${serverFn(schema, order("data.sort"))}`),
    serverFn(`z.object({ sort: ${listed} })`, `${chain("data", (last) => `${last} ?? ${last}`)} ${order("v40.sort")}`),
    `const run = async ({ data }) => { ${order("data.sort")} }; const list = createServerFn().validator(z.object({ sort: ${listed} })).handler(run);`,
    ...["'name' | 'age'", "number", "1 | 2", "string.uuid", "'name' | undefined"].map((sort) =>
      serverFn(`type({ sort: "${sort}" })`, order("data.sort")),
    ),
    serverFn(`type({ "sort?": "'name' | 'age'" })`, order("data.sort")),
    `${chain(listed, (last) => `z.union([${last}, ${last}])`)} ${serverFn("z.object({ sort: v40 })", order("data.sort"))}`,
    // A helper that puts the schema under its media type.
    `app.openapi(createRoute({ request: { body: jsonContent(z.object({ sort: ${listed} }), "Sort") } }), async (c) => { ${order('c.req.valid("json").sort')} });`,
    `const Body = z.object({ sort: ${listed} }); const list = createRoute({ request: { body: { content: { "application/json": { schema: Body } } } } }); app.openapi(list, async (c) => { ${order('c.req.valid("json").sort')} });`,
    `const Base = z.object({ sort: ${listed} }); server.registerTool("list", { inputSchema: Base.shape }, async ({ sort }) => { ${order("sort")} });`,
    `class Query extends Schema.Class<Query>("Query")({ sort: Schema.Literals(["name", "age"]) }) {} ${serverFn("Query", order("data.sort"))}`,
    // Text that can't carry syntax.
    ...[
      "z.string().uuid()",
      "z.string().pipe(z.coerce.number())",
      "z.string().regex(/^[0-9]+$/).transform(Number)",
      "pipe(string(), uuid())",
    ].map((id) => serverFn(`z.object({ name: z.string(), id: ${id} })`, order("data.id"))),
    // The field that is read, however deep it sits, and through a copy.
    serverFn(`z.object({ order: z.object({ field: ${listed}, note: z.string() }) })`, order("data.order.field")),
    serverFn(
      `z.object({ rules: z.array(z.object({ field: ${listed}, note: z.string() })) })`,
      `for (const rule of data.rules) { ${order("rule.field")} }`,
    ),
    serverFn(`z.object({ q: z.string(), sort: ${listed} })`, `const q = { ...data }; ${order("q.sort")}`),
    serverFn(`z.object({ q: z.string(), sort: ${listed} })`, `const { sort } = data ?? {}; ${order("sort")}`),
    `app.get("/", zValidator("query", z.object({ q: z.string(), sort: ${listed} })), async (c) => { await db.transaction(async (tx) => { ${order('c.req.valid("query").sort')} }); });`,
    `const router = t.router({ list: t.procedure.input(z.object({ sort: ${listed} })).input(z.object({ q: z.string() })).query(async ({ input }) => { ${order("input.sort")} }) });`,
    serverFn('(input) => ({ sort: SORTS.includes(input.sort) ? input.sort : "name" })', order("data.sort")),
    serverFn('(input) => ({ sort: input.sort === "age" ? "age" : "name" })', order("data.sort")),
    // Half-typed code must not stop the linter.
    `const list = list.input(Query); list.query(async ({ ctx }) => { ${order("ctx.column")} });`,
    `const { user } = user; ${order("COLUMNS.has(user.sort) ? user.sort : 'name'")}`,
  ],
);

const imports =
  'import { z } from "zod"; import * as v from "valibot"; import { Schema } from "effect"; import { Type } from "@sinclair/typebox"; ';
const base = `const Base = z.object({ sort: ${listed}, page: z.number() }); `;
/** The schema of a server function that reads `data.sort`, after the constants that it uses. */
const sortBy = (schema: string, constants = ""): string => imports + constants + serverFn(schema, order("data.sort"));
const parsed = (input: string): string =>
  `app.get("/", async (req, res) => { const { sort } = ${input}; ${order("sort")} });`;

// What this file doesn't know about a schema counts as "any text".
run(
  "no-raw-sql-sinks",
  "interpolatedSql",
  [
    // A schema that takes any text checks nothing, wherever it is given the input.
    ...[
      "Text.parse(req.query)",
      "Text.safeParse(req.query).data",
      "Text.parse({ sort: req.query.sort })",
      "Imported.parse(req.query)",
      "v.parse(v.object({ sort: v.string() }), req.query)",
      "Schema.decodeUnknownSync(Schema.Struct({ sort: Schema.String }))(req.query)",
    ].map(
      (read) =>
        `${imports}import { Imported } from "./query"; const Text = z.object({ sort: z.string() }); ${parsed(read)}`,
    ),
    `const Text = type({ sort: "string" }); ${parsed("Text(req.query)")}`,
    `${imports}export async function list(formData: FormData) { const { sort } = z.object({ sort: z.string() }).parse(Object.fromEntries(formData)); ${order("sort")} }`,
    // A transform writes over the field that the schema listed.
    sortBy(
      `z.object({ sort: ${listed}, raw: z.string() }).transform((q) => ({ ...q, sort: \`\${q.sort} \${q.raw}\` }))`,
    ),
    sortBy(
      `z.object({ sort: ${listed}, raw: z.string() }).transform(build)`,
      "const build = (q) => ({ sort: q.raw }); ",
    ),
    sortBy('v.pipe(v.object({ sort: v.picklist(["name"]), raw: v.string() }), v.transform((q) => ({ sort: q.raw })))'),
    // Names that only look like the library's.
    sortBy("z.object({ sort: date() })", 'import { date } from "./fields"; '),
    sortBy("z.object({ sort: Fields.Date })", 'import * as Fields from "./fields"; '),
    sortBy("z.object({ sort: Fields.Time })", "const Fields = { Time: z.string() }; "),
    sortBy("z.object({ sort: int() })", "const int = () => z.string(); "),
    sortBy(`z.object({ sort: optional(${listed}) })`, "const optional = (schema) => schema.or(z.string()); "),
    // The last one with the name counts.
    sortBy("z.extend(Base, { sort: z.string() })", base),
    sortBy("z.merge(Base, z.object({ sort: z.string() }))", base),
    sortBy(
      "Query",
      'class A extends Schema.Class<A>("A")({ sort: Schema.Literal("name") }) {} class Query extends A.extend<Query>("Query")({ sort: Schema.String }) {} ',
    ),
    sortBy(`z.object({ sort: ${listed}, [KEY]: z.string() })`, 'import { KEY } from "./key"; '),
    // A method that this kit has no line for, and fields that an open object lets back in.
    sortBy("Base.apply((schema) => schema.extend({ sort: z.string() }))", base),
    sortBy(`z.object({ sort: ${listed}.catch((failure) => failure.input) })`),
    sortBy("Base.omit({ sort: true }).passthrough()", base),
    sortBy("Base.pick({ page: true }).loose()", base),
    imports + serverFn("z.object({ page: z.number() }).passthrough()", order("data[key]")),
    imports +
      serverFn(
        "Type.Object({ page: Type.Number() }, { additionalProperties: Type.String() })",
        `for (const [key] of Object.entries(data)) { ${order("key")} }`,
      ),
    imports + serverFn(`z.tuple([${listed}, ${listed}], z.string())`, `for (const sort of data) { ${order("sort")} }`),
    // A tree whose other branch takes text.
    `${imports}const Leaf = z.object({ sort: ${listed} }); const Group = z.object({ sort: z.string(), children: z.array(z.union([Leaf, z.lazy(() => Group)])) }); ${serverFn("Group", order("data.children[0].sort"))}`,
    // The schema stands before the handler, under a name.
    `const listed = t.procedure.input(Query); export const users = listed.query(async ({ input }) => { ${order("input.sort")} });`,
    `import { config } from "./tools"; server.registerTool("list", config, async ({ sort }) => { ${order("sort")} });`,
    `const list = action.inputSchema(z.object({ sort: z.string() })).action(async ({ parsedInput }) => { ${order("parsedInput.sort")} });`,
    `app.openapi(createRoute({ request: { body: { content: { "application/json": { schema: z.object({ sort: ${listed} }) }, "application/x-www-form-urlencoded": { schema: z.object({ sort: z.string() }) } } } } }), async (c) => { ${order('c.req.valid("form").sort')} });`,
    // Copies.
    serverFn("Query", order("structuredClone(data).sort")),
    serverFn("Query", `const q = { sort: "name" }; Object.assign(q, data); ${order("q.sort")}`),
    `app.get("/", (c) => c.req.json().then((body) => pool.query(\`SELECT id FROM users LIMIT \${body.size}\`)));`,
    // Code that walks a tree, or parses with itself, must not stop the linter.
    `function render(node) { for (const child of node.children) render(child.type ?? node.next); return node.name; } ${order("render(req.query)")}`,
    `const read = (tree) => z.object({ next: z.string().transform((next) => read(next)) }).parse(tree); ${order("read(req.query).next")}`,
  ],
  [
    ...[
      "Base.parse(req.query)",
      "Base.safeParse(req.query).data",
      'v.parse(v.object({ sort: v.picklist(["name"]) }), req.query)',
      'Schema.decodeUnknownSync(Schema.Struct({ sort: Schema.Literal("name") }))(req.query)',
    ].map((read) => imports + base + parsed(read)),
    `const Sort = type({ sort: "'name' | 'age'" }); ${parsed("Sort(req.query)")}`,
    // A validator that refuses, and answers.
    `${imports}${base}app.get("/", validator("query", (value, c) => { const result = Base.safeParse(value); if (!result.success) return c.text("Invalid", 400); return result.data; }), async (c) => { ${order('c.req.valid("query").sort')} });`,
    sortBy("(input) => { if (!SORTS.includes(input.sort)) throw new Error(); return input; }"),
    sortBy("Base.parse", base),
    // What the library's other parts leave of a list.
    ...[
      "Base.partial({ page: true })",
      "Base.required({ sort: true })",
      "Base.omit({ page: true })",
      `z.object({ sort: z._default(${listed}, "name") })`,
      "z.object({ sort: Base.keyof() })",
      `z.object({ sort: z.union([z.literal("name"), z.literal("age")], { error: "No such column" }) })`,
      `z.object({ sort: z.string().regex(/^[a-z_]+$/) })`,
      `z.object({ sort: z.string().refine((sort) => SORTS.includes(sort)) })`,
      `z.object({ sort: z.string().pipe(${listed}) })`,
    ].map((schema) => sortBy(schema, base)),
    sortBy(
      `z.object({ column: ${listed}, dir: z.enum(["asc", "desc"]) }).transform((q) => ({ sort: \`\${q.column} \${q.dir}\` }))`,
    ),
    sortBy(
      "z.object({ sort: z.string().transform((text, c) => { const n = Number(text); if (n > 9) { c.addIssue('big'); return z.NEVER; } return n; }) })",
    ),
    sortBy('Schema.Struct({ sort: Schema.NullishOr(Schema.Literal("name")) })'),
    sortBy('v.pipe(v.object({ sort: v.string() }), v.object({ sort: v.picklist(["name"]) }))'),
    `${imports}const Node = z.object({ sort: ${listed}, child: z.lazy(() => Node) }); ${serverFn("Node", order("data.child.sort"))}`,
    // Only the part that is read.
    imports +
      serverFn(
        `z.object({ rules: z.array(z.object({ sort: ${listed}, note: z.string() })) })`,
        `data.rules.map((rule) => pool.query(\`SELECT id FROM users ORDER BY \${rule.sort}\`));`,
      ),
    imports + serverFn(`z.tuple([${listed}, z.string()])`, `const [sort] = data; ${order("sort")}`),
    serverFn("Query", `if (!SORTS.includes(data.sort)) return; const { sort } = data; ${order("sort")}`),
    `const cache = new Map(); cache.set(req.query.key, 5); ${order('cache.get("key")')}`,
  ],
);

const text = "z.object({ sort: z.string() })";
const low = "const low = (part) => part.toLowerCase(); ";

// Each value on its own way: this call, this item, this field.
run(
  "no-raw-sql-sinks",
  "interpolatedSql",
  [
    // Methods that move the items of a list.
    `const [sort] = [undefined, req.query.sort, "name"].filter(Boolean); ${order("sort")}`,
    `const parts = ["name", req.query.sort]; ${order("parts.toReversed()[0]")}`,
    `const parts = ["name", req.query.sort]; parts.reverse(); ${order("parts[0]")}`,
    `const parts = [req.query.sort]; parts.unshift("id"); ${order("parts[1]")}`,
    imports + serverFn(`z.object({ rules: z.tuple([${listed}, z.string()]) })`, order("data.rules.toReversed()[0]")),
    // One helper, called more than once.
    `const norm = ({ sort }) => ({ sort }); const query = norm(req.query); ${order("norm(query).sort")}`,
    `const norm = ({ sort }) => ({ sort }); ${order("norm(norm(req.query)).sort")}`,
    `const by = (column) => ({ asc: \`\${column} ASC\`, desc: \`\${column} DESC\` }); ${order('[by("name").asc, by(req.query.sort).desc].join()')}`,
    imports +
      low +
      serverFn(
        `z.object({ dir: ${listed}.transform(low), sort: z.string().transform(low) })`,
        order('[data.dir, data.sort].join(" ")'),
      ),
    `${imports}${base}${low}${order('[Base.parse(req.query).sort, low(req.query.sort)].join(" ")')}`,
    // A handler that the file also calls itself.
    `async function run({ data }) { ${order("data.sort")} } createServerFn().validator(z.object({ sort: ${listed} })).handler(run); app.get("/", (req) => run({ data: req.query }));`,
    `const seen = new Map(); seen.set(req.query.key, 1); for (const [key] of seen) { ${order("key")} }`,
    imports + serverFn("z.map(z.string(), z.number())", `for (const [key] of data) { ${order("key")} }`),
    // A parser under a name, or in a helper.
    `${imports}function validate(schema, input) { return schema.parse(input); } ${parsed(`validate(${text}, req.query)`)}`,
    `${imports}const validate = (input, schema) => { const result = schema.safeParse(input); if (!result.success) throw result.error; return result.data; }; ${parsed(`validate(req.query, ${text})`)}`,
    `${imports}const decode = Schema.decodeUnknownSync(Schema.Struct({ sort: Schema.String })); ${parsed("decode(req.query)")}`,
    `${imports}const parse = ${text}.parse; ${parsed("parse(req.query)")}`,
    `${imports}const parse = v.parser(v.object({ sort: v.string() })); ${parsed("parse(req.query)")}`,
    // The whole object holds what each part lets through.
    `const list = t.procedure.input(z.object({ id: z.number() })).input(z.object({ q: z.string() })).query(async ({ input }) => { ${order("Object.values(input).join()")} });`,
    imports + serverFn("z.object({ id: z.number() }).and(z.object({ q: z.string() }))", order("data[key]")),
    imports + serverFn('type({ id: "number" })', `for (const key of Object.keys(data)) { ${order("key")} }`),
    // `id--` begins a comment.
    sortBy("z.object({ sort: z.string().regex(/^[a-zA-Z0-9_-]+$/) })"),
    // `0-z` holds `;`, `=` and a backslash.
    sortBy("z.object({ sort: z.string().regex(/^[0-z]+$/) })"),
    // The same value under another name.
    `const rows = [{ id: 1 }]; for (const row of rows) row.sort = req.query.sort; ${order("rows[0].sort")}`,
    `const rows = [{ id: 1 }]; rows.forEach((row) => { row.sort = req.query.sort; }); ${order("rows[0].sort")}`,
    `const query = { sort: "name" }; const same = query; same.sort = req.query.sort; ${order("query.sort")}`,
    `const query = { id: 1 }; query.sort = query.next; query.next = req.query.sort; ${order("query.sort")}`,
    // All that a call hands over.
    `const list = (...parts) => parts.join(", "); ${order('list("name", req.query.sort)')}`,
    `const list = (first, ...parts) => parts[0].sort; ${order('list("name", { sort: req.query.sort })')}`,
    `const by = (table, column) => column; ${order('by(...["users", req.query.sort])')}`,
    `const [, ...others] = ["name", { sort: req.query.sort }]; ${order("others[0].sort")}`,
    `const apply = (change, part) => change(part); const low = (part) => part.trim(); ${order("apply(low, req.query.sort)")}`,
    `url.searchParams.forEach(async (value, key) => { ${order("key")} });`,
    `const seen = new Map(); seen.set(req.query.key, 1); seen.forEach(async (count, key) => { ${order("key")} });`,
    // Neither a schema's own pattern nor broken code may stop the linter.
    sortBy(`z.object({ sort: z.string().regex(/^${"[-]".repeat(40)}!$/) })`),
    sortBy("Loop", "const Loop = Loop.shape.a.or(Loop.shape.b).or(Loop.shape.c); "),
    `${imports}const V0 = z.string(); ${Array.from({ length: 30 }, (_, i) => `const V${i + 1} = z.string().transform((x) => V${i}.parse(x) + V${i}.parse(x));`).join(" ")} ${serverFn("z.object({ sort: V30 })", order("data.sort"))}`,
  ],
  [
    `const by = (column) => ({ asc: \`\${column} ASC\`, desc: \`\${column} DESC\` }); ${order('by("name").asc')}`,
    `${imports}${base}function validate(schema, input) { return schema.parse(input); } ${parsed("validate(Base, req.query)")}`,
    `${imports}${base}const parse = Base.parse; ${parsed("parse(req.query)")}`,
    `${imports}const decode = Schema.decodeUnknownSync(Schema.Struct({ sort: Schema.Literal("name") })); ${parsed("decode(req.query)")}`,
    sortBy("z.object({ sort: z.string().regex(/^[a-zA-Z0-9_]+$/) })"),
    `const seen = new Map(); seen.set(req.query.key, 1); for (const [, count] of seen) { ${order("count")} }`,
    `const parts = ["name", req.query.sort]; ${order("parts[0]")}`,
    `const rows = [{ id: 1 }]; for (const row of rows) row.other = req.query.sort; ${order("rows[0].sort")}`,
    `const list = (...parts) => parts.join(", "); app.use(list(req.query.sort)); ${order('list("name", "age")')}`,
    `const list = (first, ...parts) => first; ${order('list("name", req.query.sort)')}`,
    `const keys = Object.keys(body); keys.forEach(async (key, index) => { ${order("index")} });`,
    `const seen = new Map(); seen.set(req.query.key, 1); seen.forEach(async (count) => { ${order("count")} });`,
    imports +
      serverFn(
        `Type.Composite([Type.Object({ sort: Type.Literal("name") }), Type.Object({ page: Type.Number() })])`,
        order("data.sort"),
      ),
  ],
);

run(
  "no-dynamic-member-write",
  "dynamicWrite",
  [
    "const tags = {}; for (const pair of req.query.tags.split(',')) { const [key, value] = pair.split(':'); tags[key.trim()] = value; }",
    "el[`${req.query.a}${req.query.b}`] = value;",
    "el['inner' + req.query.kind] = value;",
    "el[ok ? '/v1/logs' : req.query.kind] = value;",
    "const state = {}; createServerFn().validator(z.object({ key: z.string() })).handler(async ({ data }) => { state[data.key] = 1; });",
  ],
  ["answers[`/v1/logs?kind=${req.query.kind}`] = answer;", "answers['/v1/logs?kind=' + req.query.kind] = answer;"],
);

run(
  "no-dynamic-regexp",
  "dynamic",
  [
    'const norm = (text: string) => text.trim(); new RegExp(norm("a") + norm(req.query.q));',
    "new RegExp(decodeURIComponent(req.query.q));",
    "export const find = (words: readonly string[]) => new RegExp(words.join('|'));",
    "export const find = (words: Array<string>) => new RegExp(words.join('|'));",
  ],
  ["const { kind } = req.query; if (!KINDS.has(kind)) return; new RegExp(kind);"],
);

run(
  "safe-redirect",
  "unsafeRedirect",
  [
    'import { redirect } from "@tanstack/react-router"; createServerFn().validator(z.object({ dest: z.string() })).handler(({ data }) => { throw redirect({ href: data.dest }); });',
    'const { searchParams, origin } = new URL(request.url); const next = searchParams.get("next") ?? "/"; export const GET = () => NextResponse.redirect(`${origin}${next}`);',
    "res.redirect(env.APP_URL + req.query.next);",
    'res.redirect("https://example.com" + req.query.next);',
    // A request for `//evil.com/`.
    "app.get('*', (c) => c.redirect(c.req.path.slice(0, -1), 301));",
    'app.get("/", (c) => c.redirect(getCookie(c, "dest") ?? "/"));',
    "res.redirect(decodeURIComponent(req.query.next));",
    'import { redirect } from "next/navigation"; export default async function Page({ searchParams }: { searchParams: Promise<{ dest?: string }> }) { const { dest } = await searchParams; redirect(dest ?? "/"); }',
    'app.get("/", zValidator("query", z.object({ url: z.string() })), (c) => c.redirect(c.req.valid("query").url));',
    // `//evil.com` starts with a slash too.
    'const { next } = req.query; res.redirect(next.startsWith("/") ? next : "/");',
  ],
  [
    'const { next } = req.query; res.redirect(isSafeRedirect(next) ? next : "/");',
    "const { next } = req.query; if (!ALLOWED.has(next)) return; res.redirect(next);",
    "export const GET = () => NextResponse.redirect(`${origin}/teams/${id}`);",
    "const url = new URL(request.url); export const GET = () => Response.redirect(`${moved}${url.search}`);",
    "const { q } = req.query; res.redirect(`${home}${q ? `?q=${q}` : ''}`);",
  ],
);

run(
  "no-plain-secret-compare",
  "plainCompare",
  [
    'const store = await headers(); if (store.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) deny();',
    'const { headers } = req; if (headers["x-api-key"] !== process.env.API_KEY) deny();',
    // Whoever sends the guess picks the row by it.
    'const key = keys.find((key) => key.apiKey === req.headers["x-api-key"]);',
    "const { email, password } = req.body; const user = users.find((user) => user.email === email && user.password === password);",
    "const { refreshToken } = await c.req.json(); if (current.refreshToken !== refreshToken) deny();",
    // A schema doesn't stop a guess, whatever it says.
    'app.post("/", async (c) => { const { resetToken } = c.req.valid("json"); if (user.resetToken !== resetToken) deny(); });',
    "app.use(bearerAuth({ verifyToken: async (token) => token === env.API_TOKEN }));",
    // The cookie picks the user. The token is the server's.
    'const { token } = c.req.valid("json"); if (c.req.user.resetToken !== token) deny();',
    "const user = await getUserFromCookie(c); if (user.resetToken !== (await c.req.json()).resetToken) deny();",
  ],
  [
    "const { refreshToken } = await load(); if (current.refreshToken !== refreshToken) save();",
    // One caller sent both.
    "const { csrfToken } = await c.req.json(); if (csrfToken !== (await getCsrfCookie(c))) deny();",
    'const { csrfToken } = c.req.valid("json"); if (csrfToken !== (await getCsrfCookie(c))) deny();',
  ],
);

run(
  "no-module-state",
  "callData",
  [
    "let currentUser: User | null = null; app.use(async (c, next) => { if (!currentUser) currentUser = await load(c); await next(); });",
    "let currentUser: User; export const me = async (req: Request) => (currentUser ??= await loadUser(req));",
    "let client: Client; export function get(req: Request) { if (!client) client = createClient(URL, { headers: { Authorization: req.headers.authorization } }); return client; }",
    "let currentUser: User; export function setCurrentUser(user: User) { currentUser = user; }",
    "const state = {}; app.use(async (c, next) => { state.user = await loadUser(c); await next(); });",
    'const cache = new Map(); app.use(async (c, next) => { cache.set("me", await loadUser(c)); await next(); });',
  ],
  [
    "let client: Client; export function get(url: string) { if (!client) client = createClient(url); return client; }",
    "let logger: Logger; export function setLogger(next: Logger) { logger = next; }",
    'const cache = new Map(); export async function rates(db: Db) { cache.set("rates", await loadRates(db)); }',
  ],
);

run(
  "no-sensitive-output",
  "sensitiveValue",
  [
    'app.post("/forgot", async (c) => c.json({ ok: true, resetToken }));',
    'app.get("/me", (c) => c.json({ id: user.id, totpSecret: user.totpSecret }));',
  ],
  ['app.post("/keys", async (c) => c.json({ apiKey }));'],
);
run(
  "no-sensitive-output",
  "envSecret",
  ['app.get("/config", (c) => c.json({ key: env.STRIPE_SECRET_KEY }));'],
  ['app.get("/config", (c) => c.json({ key: env.STRIPE_PUBLISHABLE_KEY }));'],
);
run(
  "no-sensitive-output",
  "errorResponse",
  [
    "app.onError((err, c) => { if (err instanceof AppError) return c.json({ stack: err.stack }); return c.text('error', 500); });",
    "app.onError((err, c) => { if (err instanceof DatabaseError) return c.json({ error: err.message }); return c.text('error', 500); });",
  ],
  [
    "app.onError((err, c) => { if (err instanceof AppError) return c.json({ error: err.message }); return c.text('error', 500); });",
  ],
);

run(
  "no-weak-crypto",
  "weakHash",
  [
    'import crypto from "node:crypto"; const hash = crypto.createHash("sha1"); hash.update(req.body.password); await save(hash.digest("hex"));',
    'import { createHash } from "node:crypto"; const sha1 = (text: string) => createHash("sha1").update(text).digest("hex"); if (sha1(body + SECRET) === signature) accept();',
    'import { createHash } from "node:crypto"; const hashPin = (pin: string) => createHash("md5").update(pin).digest("hex");',
    'import { createHash } from "node:crypto"; class PasswordService { hash(text: string) { return createHash("sha1").update(text).digest("hex"); } }',
  ],
  [
    'import { createHash } from "node:crypto"; const sha1 = (text: string) => createHash("sha1").update(text).digest("hex"); const etag = sha1(page);',
  ],
);

run(
  "no-json-parse-cast",
  "unsafeCast",
  [
    // `{ email: { $ne: null } }` fits neither, and nothing says so.
    "const body = JSON.parse(await c.req.text()) as { email?: string };",
    "const body = JSON.parse(await c.req.text()) as Partial<User>;",
  ],
  ["const body = JSON.parse(await c.req.text()) as { email?: unknown };"],
);

run(
  "no-unguarded-throwing-builtin",
  "unguarded",
  ['socket.on("message", (raw) => { const event = JSON.parse(raw.toString()); apply(event); });'],
  ['socket.on("message", (raw) => { try { apply(JSON.parse(raw.toString())); } catch (error) { drop(error); } });'],
);

/** `redirectNotManual` is for servers, where the preset asks for it. */
const keepsKey = (headers: string): string =>
  `await fetch("https://api.example.com/v1", { signal: AbortSignal.timeout(5000), headers: ${headers} });`;

tester.run(
  "require-fetch-deadline (a key that a redirect carries along)",
  plugin.rules["require-fetch-deadline"] as unknown as Parameters<RuleTester["run"]>[1],
  {
    valid: [keepsKey("new Headers({ Authorization: key })"), keepsKey('[["accept", "text/html"]]')].map((code) => ({
      code,
      options: [{ requireManualRedirect: true }],
    })),
    invalid: [
      keepsKey('new Headers({ "x-api-key": key })'),
      keepsKey('[["x-api-key", key]]'),
      `const headers = new Headers(); headers.set("x-api-key", key); ${keepsKey("headers")}`,
      `const headers: Record<string, string> = {}; headers["x-api-key"] = key; ${keepsKey("headers")}`,
    ].map((code) => ({
      code,
      options: [{ requireManualRedirect: true }],
      errors: [{ messageId: "redirectNotManual" }],
    })),
  },
);
