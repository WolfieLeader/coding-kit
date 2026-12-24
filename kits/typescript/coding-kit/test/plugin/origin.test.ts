import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import type { RuleModule } from "../../src/plugin/ast.ts";
import { originOf, type Origin } from "../../src/plugin/origin.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** Reports where the argument of `see(value)` comes from. */
const seeOrigin: RuleModule = {
  meta: { type: "problem", docs: { description: "test" }, messages: { origin: "{{origin}}" }, schema: [] },
  create: (context) => ({
    CallExpression(node) {
      if (node.callee?.type !== "Identifier" || node.callee.name !== "see") return;
      context.report({ node, messageId: "origin", data: { origin: originOf(node.arguments?.[0], context) } });
    },
  }),
};

const CASES: Readonly<Record<Origin, readonly string[]>> = {
  fixed: [
    "see('name');",
    "see(1 + 2);",
    "see(String(limit - 1));",
    "const page = 3; see(`page ${page}`);",
    "see(rows.length);",
    // The code lists what a client may send.
    "app.get('/', zValidator('query', z.object({ sort: z.enum(['a', 'b']) })), (c) => see(c.req.valid('query').sort));",
    "const Query = v.object({ sort: v.picklist(['a', 'b']) }); createServerFn().validator(Query).handler((ctx) => see(ctx.data.sort));",
    "defineAction({ input: z.object({ page: z.number() }), handler: async (input) => see(input.page) });",
    "see(new Date().toISOString());",
    "see(crypto.randomUUID());",
    // A pick between parts that the code wrote.
    "see(isDesc ? 'DESC' : 'ASC');",
    "const COLUMNS = { name: 'full_name', age: 'age' } as const; export const f = (key: string) => see(COLUMNS[key]);",
    "for (const table of ['users', 'teams']) see(table);",
    "const tables = ['users', 'teams'] as const; tables.forEach((table) => see(table));",
    "see(['a', 'b'].map((part) => `(${part})`).join('|'));",
    "const wrap = (part: string) => `(${part})`; see(['a', 'b'].map(wrap).join('|'));",
    "see(ids.map(() => '?').join(', '));",
    "see(ids.map((_, i) => `$${i + 1}`).join(', '));",
    "see(Array.from(names, (name) => RegExp.escape(name)).join('|'));",
    "const fold = (text: string) => ['a', 'b'].reduce((all, from) => `f(${all}, ${from})`, text); see(fold('name'));",
    "const WORD = String.raw`\\w+`; see(String.raw`^${WORD}$`);",
    "see(/a+/.source);",
    // The type lets nothing else in.
    "export const f = (limit: number) => see(limit);",
    "type Order = 'asc' | 'desc'; export function f(order: Order) { see(order); }",
    "interface Query { limit?: number } export function f(query: Query) { see(query.limit); }",
    "export function f({ order = 'asc' }: { order?: 'asc' | 'desc' }) { see(order); }",
    "export function f<Row>(key: keyof Row) { see(key); }",
    // Escaped.
    "export const f = (text: string) => see(RegExp.escape(text));",
    "export const f = (text: string) => see(text.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'));",
    "export const f = (text: string) => see(text.replace(/[.+?^${}()|[\\]\\\\]/g, (char) => '\\\\' + char));",
    "export const f = (text: string) => see(text.replace(/[^a-z]/g, ''));",
    "export const f = (text: string) => see(quoteIdent(text));",
    "function order(isDesc: boolean) { if (isDesc) return 'DESC'; return 'ASC'; } see(order(true));",
    "export function quoted(name: string) { return `\"${name}\"`; } see(quoted('users'));",
    // Every caller is in the file.
    "function read(table: string) { see(table); } read('users'); read('teams');",
    "let sql = 'SELECT 1'; sql += ' LIMIT 1'; see(sql);",
    "import { MAX_ROWS } from './limits'; see(MAX_ROWS);",
    // A type and a function that name themselves.
    "type Tree = 1 | Tree[]; export const f = (tree: Tree) => see('a');",
    "const walk = (n: number): string => (n === 0 ? '' : `x${walk(n - 1)}`); see(walk(3));",
    "enum Order { Asc = 'asc' } see(Order.Asc);",
    // Half-typed code names itself.
    "const { user } = user; see(user);",
    "export const f = (n: number) => see(n++);",
    "let key; for (key in { a: 1, b: 2 }) see(key);",
    "(function (table) { see(table); })('users');",
    "Array.from(['a', 'b'], (part) => see(part));",
    "Array.from(rows, (row, index) => see(index));",
    "load().then((row, index) => see(index));",
    "['a', 'b'].reduce((all, part, index) => see(index), '');",
    "see(['a', 'b'].map(String).join('|'));",
    "see([...['a', 'b']].join('|'));",
    "const read = () => { const other = () => req.query.sort; return 'a'; }; see(read());",
    "const Query = type({ sort: \"'a' | 'b'\" }); app.get('/', (req) => see(Query.assert(req.query).sort));",
  ],
  unknown: [
    "import { column } from './columns'; see(column);",
    // It is run in place, and calls itself with something else.
    "(function page(after) { see(after); page(load()); })('');",
    "import type { Table } from './tables'; export const f = (table: Table) => see(table);",
    "see(process.env.PATTERN);",
    "import { load } from './load'; const row = await load(); see(row.name);",
    "const handlers = { run(value) { see(value); } };",
    "run((value) => see(value));",
    "rows.visit((value) => see(value));",
    "app.get('/', (req) => see(z.object({ sort: z.string() }).safeParse(req.query).success));",
  ],
  text: [
    "export const f = (sort: string) => see(sort);",
    "export function f(sort: string | undefined) { see(sort ?? 'name'); }",
    "export function f(names: string[]) { see(names.join('|')); }",
    "export function f({ sort }: { sort: string }) { see(sort); }",
    "export function f({ sort = 'name' }: { sort?: string }) { see(sort); }",
    "interface Query { sort: string } export function f(query: Query) { see(`ORDER BY ${query.sort}`); }",
    "type Query = { sort: string }; export const f = (query: Query) => { const { sort } = query; see(sort); };",
    "export const f = (value: unknown) => see(`^${value}`);",
    "export class Repo { list(sort: string) { see(sort.trim()); } }",
    "function clean(name: string) { return name.trim(); } see(clean(input));",
    "export const f = (names: string[]) => see(names.map((name) => { const part = `^${name}`; return part; }).join('|'));",
    // One of the callers passes anything.
    "function read(table: string) { see(table); } read('users'); export const f = (name: string) => read(name);",
    "export const f = (name: string) => { const parts: string[] = []; parts.push(`name = '${name}'`); see(parts.join(' AND ')); };",
    "export const f = (name: string) => { let sql = 'SELECT 1'; sql += name; see(sql); };",
    "export const f = (name: string) => { const table: Record<string, string> = {}; table.name = name; see(table.name); };",
    "export const f = (text: string) => see(text.replace('a', 'b'));",
    "export const f = (text: string) => see(isRaw ? text : 'a');",
    "export const f = (ID: string) => see(ID);",
  ],
  request: [
    "function read(c: Context) { const sort = c.req.query('sort'); return { sort }; } export const f = (c: Context) => { const { sort } = read(c); see(sort); };",
    "app.get('/', (c) => see(c.req.query('sort')));",
    "app.get('/', (c) => see([...c.req.queries('sort')].join('|')));",
    "app.get('/', (c) => ((sort: string) => see(sort))(c.req.query('sort')));",
    "app.get('/', (c) => see(c.req.queries('sort').map(String).join('|')));",
    "app.get('/', (c) => { Array.from(c.req.queries('sort'), (part) => see(part)); });",
    "app.get('/', (c) => { let part; for (part of c.req.queries('sort')) see(part); });",
    "socket.on('message', (text) => see(text));",
    "const Query = type({ sort: 'string' }); app.get('/', (req) => see(Query.assert(req.query).sort));",
    "app.get('/', (req) => see(z.object({ sort: z.string() }).safeParse(req.query).data.sort));",
    "app.get('/', (c) => { const { sort } = c.req.query(); see(`ORDER BY ${sort}`); });",
    "app.post('/', async (c) => { const body = await c.req.json(); see(body.sort); });",
    "export async function POST(request: Request) { const { sort } = await request.json(); see(sort); }",
    "export function GET(request: Request) { see(new URL(request.url).searchParams.get('q')); }",
    "app.get('/', (req, res) => see(req.params.id));",
    "function read(sort: unknown) { see(sort); } app.get('/', (req, res) => read(req.query.sort));",
    "export async function save(formData: FormData) { see(String(formData.get('name'))); }",
    // A schema in another file doesn't show what it lets through.
    "app.get('/', (c) => see(c.req.valid('query').sort));",
    "defineAction({ input: Query, handler: async ({ sort }) => see(sort) });",
    "createFileRoute('/')({ validateSearch: z.object({ to: z.string() }), beforeLoad: ({ search }) => see(search.to) });",
    "const f = Effect.gen(function* () { const query = yield* HttpServerRequest.schemaSearchParams(Query); see(query.sort); });",
    // Whoever wrote the link decides what the page's address holds.
    "see(location.hash.slice(1));",
    "see(window.location.search);",
    "export function Settings() { const { hash } = useLocation(); see(hash.slice(1)); }",
    "export default async function Page(props: Props) { const query = await props.searchParams; see(query?.viewer as string); }",
  ],
};

/** Schemas of `{ sort }`, by what they let through: only what the code lists, or any text a client sends. */
const SCHEMAS: Readonly<Record<"fixed" | "request", readonly string[]>> = {
  fixed: [
    "z.pick(z.object({ sort: z.enum(['a']), q: z.string() }), ['sort'])",
    "z.object({ sort: z.enum(['a']), q: z.string() }).pick({ sort: true })",
    "z.codec(z.string(), z.object({ sort: z.enum(['a']) }))",
    "z.preprocess(JSON.parse, z.object({ sort: z.enum(['a']) }))",
    "z.object({ sort: z.string() }).transform(Input, z.object({ sort: z.number() })).pipe(z.object({ sort: z.enum(['a']) }))",
    "z.object({ sort: z.catch(z.enum(['a']), 'a') })",
    "v.object({ sort: v.fallback(v.picklist(['a']), 'a') })",
    "z.object({ sort: z.templateLiteral(['page-', z.number()]) })",
    "z.object({ sort: z.instanceof(Date) })",
    "z.object({ sort: isOld ? z.enum(['a']) : z.enum(['b']) })",
    "z.record(z.string(), z.enum(['a']))",
    "type({ sort: \"'a' | 'b'\", '+': 'reject' })",
  ],
  request: [
    "z.pick(z.object({ sort: z.string() }), ['sort'])",
    "z.object({ sort: z.string() }).pick(mask)",
    "z.codec(z.string(), z.object({ sort: z.string() }))",
    "z.preprocess(JSON.parse, z.object({ sort: z.string() }))",
    "z.object({ sort: z.catch(z.enum(['a']), (failure) => failure.input) })",
    "z.object({ sort: z.templateLiteral(['page-', z.string()]) })",
    "z.object({ sort: z.instanceof(Name) })",
    "z.object({ sort: isOld ? z.enum(['a']) : z.string() })",
    "z.record(z.enum(['sort']), z.string())",
    "type({ sort: 'string', '+': 'reject' })",
    "type({ page: 'number' })",
  ],
};
/** Lists, whose first item goes to `see`. */
const LISTS: typeof SCHEMAS = {
  fixed: ["z.enum(['a']).array()", "z.tuple([z.enum(['a'])]).rest(z.number())"],
  request: ["z.string().array()", "z.tuple([z.enum(['a'])]).rest(z.string())", "z.map(z.string(), z.number())"],
};
const handled = (schemas: typeof SCHEMAS, read: string) =>
  Object.entries(schemas).flatMap(([origin, codes]) =>
    codes.map((schema) => ({
      code: `createServerFn().validator(${schema}).handler((ctx) => see(${read}));`,
      errors: [{ message: origin }],
    })),
  );
tester.run("originOf (what a schema lets through)", seeOrigin as unknown as Parameters<RuleTester["run"]>[1], {
  valid: [],
  invalid: [...handled(SCHEMAS, "ctx.data.sort"), ...handled(LISTS, "ctx.data[0]")],
});

tester.run("originOf", seeOrigin as unknown as Parameters<RuleTester["run"]>[1], {
  valid: ["other(value);"],
  invalid: Object.entries(CASES).flatMap(([origin, codes]) =>
    codes.map((code) => ({ code, errors: [{ message: origin }] })),
  ),
});

// Each of these comparisons asks about the variables of the others. Without a memory of the ones already asked, the
// work multiplies with every line: these nine took 42 seconds.
const TANGLE = Array.from({ length: 9 }, (_, i) => {
  const [next, last] = [`v${(i + 1) % 9}`, `v${(i + 8) % 9}`];
  return `let v${i} = load(${i}); if (${next} === ${last}) v${i} = ${next}; if (v${i} !== ${last}) ${next} = v${i};`;
}).join("\n");

tester.run("originOf (variables that depend on each other)", seeOrigin as unknown as Parameters<RuleTester["run"]>[1], {
  valid: [],
  invalid: [{ code: `${TANGLE}\nif (v0 === v1) see(v0);`, errors: 1 }],
});
