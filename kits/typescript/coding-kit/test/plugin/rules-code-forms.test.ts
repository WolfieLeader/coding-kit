import { describe, expect, it } from "vitest";

import { classesInPattern } from "../../src/plugin/rules/no-style-assertions.ts";
import { type Cases, createTester, getRule } from "./rule-tester.ts";

const tester = createTester("tsx");

interface Forms {
  readonly filename?: string;
  readonly options?: readonly unknown[];
  readonly invalid?: Readonly<Record<string, readonly string[]>>;
  readonly valid?: readonly string[];
}

/**
 * The forms of code that a rule says it reads, each under the message it gets: both branches of a condition, a value
 * behind a const, `import x = require()`, and each option. The right code next to them keeps the rule from guessing.
 */
function forms(name: string, { filename, options, invalid = {}, valid = [] }: Forms): void {
  const title = options === undefined ? name : `${name} ${JSON.stringify(options)}`;
  const given = { ...(options && { options: [...options] }), ...(filename !== undefined && { filename }) };
  tester.run(`${title} (code forms)`, getRule(name), {
    invalid: Object.entries(invalid).flatMap(([messageId, codes]) =>
      codes.map((code) => ({ code, ...given, errors: [{ messageId }] })),
    ),
    valid: valid.map((code) => ({ code, ...given })),
  } as Cases);
}

// One bad class per case. Each case hides it in another part of a class list.
forms("no-raw-colors", {
  invalid: {
    rawColor: [
      '<p className="  bg-red-500  " />',
      "<p className={`p-2 bg-red-500 ${size}`} />",
      '<p className={`p-2 ${isOn ? "bg-red-500" : "p-1"}`} />',
      '<p className={isOn ? "p-1" : "bg-red-500"} />',
      '<p className={isOn && "bg-red-500"} />',
      '<p className={given || "bg-red-500"} />',
      'cn(["p-1", ["bg-red-500"]]);',
      'cn([...["bg-red-500"]]);',
      'cn(...["bg-red-500"]);',
      'cn({ "bg-red-500": isOn });',
      'cn({ ["bg-red-500"]: isOn });',
      'cn("p-1", isOn ? undefined : "hover:bg-red-500");',
      'twMerge("md:hover:bg-[#ff0000]");',
      'styles.cn("bg-red-500");',
      'cva("bg-red-500");',
      'cva("p-1", { variants: { tone: { danger: "bg-red-500", calm: "bg-muted" } } });',
      'cva("p-1", { variants: { tone: { danger: ["p-1", "bg-red-500"] } } });',
      'cva("p-1", { compoundVariants: [{ tone: "danger", class: "bg-red-500" }] });',
      'cva("p-1", { compoundVariants: [{ tone: "danger", className: "bg-red-500" }] });',
      'cva("p-1", { variants: { tone: { danger: "p-1" } }, compoundVariants: [{ class: "text-white" }] } as const);',
      // Tailwind's mark for `!important`, before the class in version 3 and after it in version 4.
      '<p className="!bg-red-500" />',
      '<p className="bg-red-500!" />',
      '<p className="bg-[#ff0000]/50" />',
    ],
  },
  valid: [
    "<p className />",
    '<p className="" />',
    '<p className="bg-muted text-foreground" />',
    '<p title="bg-red-500" />',
    '<p xlink:href="bg-red-500" />',
    // The left side of `&&` is a condition.
    '<p className={tone === "bg-red-500" && "p-1"} />',
    '<p className={pick("bg-red-500")} />',
    'cn({ [tone]: isOn, ...rest, "p-1": tone === "bg-red-500" });',
    'cva("p-1", options);',
    'cva("p-1", { variants, compoundVariants });',
    'cva("p-1", { variants: { ...sizes, tone: tones, size: { ...small, lg: "p-4" } }, compoundVariants: [shared, { tone: "x" }] });',
    'cva("p-1", { defaultVariants: { tone: "bg-red-500" } });',
    'paint("bg-red-500");',
  ],
});

forms("no-raw-colors", {
  options: [{ classFunctions: ["tw"], allowTokens: ["bg-red-500", "hover:text-white"], allowWhiteBlack: false }],
  invalid: { rawColor: ['tw("bg-red-600");', 'tw("text-white");'] },
  valid: ['tw("md:bg-red-500");', 'tw("hover:text-white");', 'cn("bg-red-600");'],
});

forms("no-arbitrary-values", {
  options: [{ allowValues: ["w-[347px]"] }],
  invalid: {
    arbitraryValue: ['cn("p-1 w-[348px]");', '<p className={cn(["h-[3px]"])} />', 'cn("transition-[width,height]");'],
  },
  valid: ['cn("md:w-[347px]");', 'cn("w-[var(--width)] p-1");', "cn();", 'cn("w-full");'],
});

forms("no-arbitrary-values", {
  invalid: {
    arbitraryValue: [
      'const cls = "p-[13px]"; <p className={cls} />',
      "const cls = `flex p-[13px]`; <p className={cls} />",
      'const cls = "p-[13px]"; cn("flex", cls);',
      'const cls = "p-[13px]"; <p className={isOn ? cls : undefined} />',
      'const cls = "p-[13px]"; <p className={`flex ${cls}`} />',
      'const cls = "p-[13px]" as const; const all = cls; <p className={all} />',
      'const cls = { "p-[13px]": isOn }; cn(cls);',
      'cva("flex", { variants: { size: { sm: small } } }); const small = "p-[13px]";',
      // One class to change, so one report.
      'const cls = "p-[13px]"; <><p className={cls} /><b className={cn("flex", cls)} /></>',
      '<p className="[--gap:13px]" />',
      '<p className="md:[--gap:1.5rem]" />',
      '<p className="[--gap:.5em]" />',
      '<p className="[--gap:-13px]" />',
      '<p className="[--gap:calc(var(--spacing)+13px)]" />',
      '<p className="[--inset:0px_13px]" />',
    ],
  },
  valid: [
    'const cls = "p-4"; <p className={cls} />',
    'import { cls } from "./cls"; <p className={cls} />',
    "const Card = ({ cls }) => <p className={cls} />;",
    // Text that no class list gets.
    'const text = "p-[13px]"; <p title={text} />',
    '<p className="[--gap:var(--spacing-4)]" />',
    '<p className="[--gap:--spacing(4)]" />',
    '<p className="[--gap:calc(var(--spacing)*4)]" />',
    // Zero is zero in every theme, and these aren't sizes.
    '<p className="[--gap:0px] [--inset:0.0rem]" />',
    '<p className="[--columns:3] [--side:left] [--sheen:200_200_200] [--angle:90deg] [--at:50%]" />',
  ],
});
forms("no-arbitrary-values", { options: [{ allowValues: ["[--gap:13px]"] }], valid: ['cn("[--gap:13px]");'] });

forms("no-inline-styles", {
  invalid: {
    inlineStyle: [
      "<p style={isWide ? { width: 1 } : undefined} />",
      "<p style={isWide ? null : { width: 1 }} />",
      "<p style={isWide && { width: 1 }} />",
      "<p style={props.style ?? { width: 1 }} />",
      "<p style={{ ...{ width: 1 } }} />",
      '<p style={{ "--gap": 1, width: 1 }} />',
    ],
    dynamicStyle: ["<p style={{ [side]: 1 }} />", "<p style={{ ...position }} />", "<p style={position} />"],
  },
  valid: [
    "<p style={style} />",
    "<p style={{ ...props.style }} />",
    "<p style={isWide ? undefined : null} />",
    '<p style={isWide && { "--gap": 1 }} />',
    "<p style={style || undefined} />",
    "<p style />",
    "<p width={{ width: 1 }} />",
  ],
});

// The rule asks for `--*` properties, so a const of nothing else passes. Any other key in it is one like in the prop.
forms("no-inline-styles", {
  invalid: {
    dynamicStyle: [
      'const vars = { "--gap": gap, width: 1 }; <p style={vars} />',
      "const vars = { width: 1 }; <p style={vars} />",
      'const vars = { "--gap": gap, ...position }; <p style={vars} />',
      'const vars = { "--gap": gap, [side]: 1 }; <p style={vars} />',
      "const vars = makeVars(gap); <p style={vars} />",
      'import { vars } from "./vars"; <p style={vars} />',
      // It can hold something else by then.
      'let vars = { "--gap": gap }; vars = position; <p style={vars} />',
      'const vars = { "--gap": gap }; vars.width = 1; <p style={vars} />',
      'const vars = { "--gap": gap }; Object.assign(vars, position); <p style={vars} />',
      // The same writes behind a cast, or through another name of the object.
      'const vars = { "--gap": gap }; (vars as any)[side] = 1; <p style={vars} />',
      'const vars = { "--gap": gap }; (vars as Style).color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; vars!.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; Object.assign(vars as object, position); <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = vars; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = vars as Style; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = vars; const last = ref; last.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; let ref; ref = vars; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = vars; vars.color = "red"; <p style={ref} />',
      'const vars = { "--gap": gap }; const ref = vars; const all = vars; ref.color = "red"; <p style={all} />',
      'let vars; vars = { "--gap": gap }; const ref = vars; ref.color = "red"; <p style={vars} />',
      // The other name may hold another object too.
      'const vars = { "--gap": gap }; const ref = isOn ? vars : other; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = isOn ? other : (vars as Style); ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = fallback ?? vars; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = vars || other; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; const ref = isOn && vars; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; let ref; ref = isOn ? (isWide ? vars : a) : b; ref.color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; (isOn ? vars : other).color = "red"; <p style={vars} />',
      'const vars = { "--gap": gap }; Object.assign(isOn ? vars : other, position); <p style={vars} />',
    ],
  },
  valid: [
    'const vars = { "--c": color }; <i style={vars} />',
    'const vars = { "--c": color, "--gap": 1 } as React.CSSProperties; <i style={vars} />',
    'const vars = { "--c": color } satisfies Vars; const all = vars; <i style={all} />',
    'const vars = { "--c": color }; const all = vars as Style; <><i style={all} /><b style={vars as Style} /></>',
    'const vars = { "--c": color }; const other = { ...vars }; other.width = 1; <i style={vars} />',
    'function Dot({ color }) { const vars = { "--c": color }; return <i style={vars} />; }',
    'const vars = { "--c": color }; <i style={isOn ? vars : undefined} />',
    'const vars = { "--c": color }; const ref = isOn ? vars : other; <i style={vars} title={ref} />',
    // It is only asked for, and not handed on.
    'const vars = { "--c": color }; const ref = vars ? other : more; ref.color = "red"; <i style={vars} />',
    'const vars = { "--c": color }; const ref = vars && other; ref.color = "red"; <i style={vars} />',
    'const vars = { "--c": color }; <i style={{ ...vars, "--gap": 1 }} />',
    'const vars = { "--c": color }; <div style={vars}><i style={vars} /></div>',
  ],
});
forms("no-inline-styles", {
  options: [{ allowCustomProperties: false }],
  invalid: { dynamicStyle: ['const vars = { "--c": color }; <i style={vars} />'] },
});

// Whoever passes `style` to a component writes it in a `style` prop, where this rule reads it. Nobody reads any other.
forms("no-inline-styles", {
  invalid: {
    dynamicStyle: [
      "<p style={item.style} />",
      "items.map((item) => <p style={item.style} />);",
      "<p style={{ ...item.style }} />",
      "const Card = (props) => <p style={props.item.style} />;",
      "const Card = ({ item }) => <p style={item.style} />;",
      "const props = getProps(); <p style={props.style} />",
      'const style = { color: "red" }; <p style={style} />',
      "const style = item.style; <p style={style} />",
      "const { style } = item; <p style={style} />",
      "const style = getComputedStyle(node); <p style={style} />",
      'let style; style = { color: "red" }; <p style={style} />',
      'import { style } from "./card"; <p style={style} />',
      "const Card = (props) => { const { item: { style } } = props; return <p style={style} />; };",
      "const Card = ({ item: { style } }) => <p style={style} />;",
      "const Card = memo((given, item) => <p style={item.style} />);",
      "const card = place((item) => <p style={item.style} />);",
      "const [item, others] = splitItems(props, []); <p style={item.style} />",
      "const all = mergeProps(props, item); <p style={all.style} />",
    ],
  },
  valid: [
    "<p style={props.style} />",
    "const Card = (props) => <p style={props.style} />;",
    "const Card = (props = {}) => <p style={props?.style} />;",
    "function Card(given) { return <p style={given.style} />; }",
    "const Card = memo((given) => <p style={given.style} />);",
    "const Card = memo(forwardRef((given, ref) => <p ref={ref} style={given.style} />));",
    "export default memo(function Card(given) { return <p style={given.style} />; });",
    "const Card = ({ style }) => <p style={style} />;",
    "const Card = ({ style = {} }) => <p style={style} />;",
    "const Card = ({ style: rootStyle }) => <p style={rootStyle} />;",
    "const Card = ({ id, ...rest }) => <p style={rest.style} />;",
    "const Card = (props) => { const { style } = props; return <p style={style} />; };",
    "const Card = (props) => { const { id, ...rest } = props; return <p style={rest.style} />; };",
    "const Card = (props) => { const style = props.style; return <p style={style} />; };",
    "const Card = (props) => { const all = props; return <p style={all.style} />; };",
    "const Card = ({ style, isOn }) => { const own = isOn ? style : undefined; return <p style={own} />; };",
    "class Card { render() { return <p style={this.props.style} />; } }",
    "class Card { render() { const { style } = this.props; return <p style={style} />; } }",
    // Solid's way to take some props out.
    'const Card = (props) => { const [local, rest] = splitProps(props, ["style"]); return <p style={local.style} />; };',
    'const Card = (props) => { const all = mergeProps({ gap: 1 }, props); const [local] = splitProps(all, ["style"]); return <p style={local.style} />; };',
    // A list that draws only what is on screen places each row with it.
    "<List row={({ index, style }) => <p style={style}>{index}</p>} />",
  ],
});

// Nothing but custom properties, in the other ways to write them.
forms("no-inline-styles", {
  invalid: {
    dynamicStyle: [
      'const vars: CssVariables = { "--gap": gap, color: "red" }; <p style={vars} />',
      'const vars: CssVariables = {}; vars["--gap"] = gap; vars.color = "red"; <p style={vars} />',
      "const vars: CssVariables = {}; vars[`${side}`] = gap; <p style={vars} />",
      "const vars: CssVariables = {}; vars[side] = gap; <p style={vars} />",
      "<p style={{ [`${name}`]: 1 }} />",
      "<p style={{ [`x--${name}`]: 1 }} />",
      'const toVars = () => ({ color: "red" }); <p style={toVars()} />',
      "const toVars = (gap) => { if (!gap) return position; return { '--gap': gap }; }; <p style={toVars(1)} />",
      'const vars = useMemo(() => ({ "--gap": gap, color: "red" }), [gap]); <p style={vars} />',
      'const vars = isOn ? { "--gap": 1 } : position; <p style={vars} />',
      'const vars = { "--gap": 1, ...(isOn ? position : {}) }; <p style={vars} />',
      // A cast is only a claim.
      "<p style={position as CssVariables} />",
    ],
    inlineStyle: ['<p style={{ color: "red" } as CssVariables} />'],
  },
  valid: [
    'const vars: CssVariables = { "--gap": gap }; <p style={vars} />',
    'const vars = { "--gap": gap } satisfies CssVariables; <p style={vars} />',
    'const style: CssVariables = { "--gap": gap }; <p style={style} />',
    'const vars: CssVariables = {}; vars["--gap"] = gap; <p style={vars} />',
    "const vars: CssVariables = {}; for (const key of keys) vars[`--${key}`] = colors[key]; <p style={vars} />",
    '<p style={{ ["--gap" as string]: 1 }} />',
    "<p style={{ [`--${name}`]: 1 }} />",
    '<p style={{ ["--" + name]: 1 }} />',
    'const vars = { "--gap": gap }; <p style={vars} title={vars["--gap"]} />',
    'const vars = isOn ? { "--gap": 1 } : undefined; <p style={vars} />',
    'const vars = isOn && { "--gap": 1 }; <p style={vars} />',
    'const vars = { "--gap": 1, ...(isOn ? { "--row": 2 } : {}) }; <p style={vars} />',
    'const toVars = (gap: number): CssVariables => ({ "--gap": gap }); <p style={toVars(1)} />',
    'function toVars(gap: number) { return { "--gap": gap }; } <p style={toVars(1)} />',
    'const vars = useMemo<CssVariables>(() => ({ "--gap": gap }), [gap]); <p style={vars} />',
  ],
});

forms("no-inline-styles", {
  options: [{ allowKeys: ["width"], allowCustomProperties: false }],
  invalid: { inlineStyle: ['<p style={{ width: 1, "--gap": 1 }} />', "<p style={{ width: 1, height: 1 }} />"] },
  valid: ["<p style={{ width: 1 }} />", "const style = { width: 1 }; <p style={style} />"],
});

forms("no-type-predicates", {
  invalid: {
    typePredicate: [
      "const isUser = (value: unknown): value is User => (value as User).id !== undefined;",
      'const isUser = (value: unknown): value is User => typeof value === "object";',
      "const isUser = (value: unknown): value is User => value instanceof Account;",
      "const isUser = (value: unknown): value is User => other instanceof User;",
      "const isUser = (value: unknown): value is User => !(value instanceof User);",
      "const isUser = (value: unknown): value is User => value instanceof User || isRecord(value);",
      "const isUser = (value: unknown): value is User | Account => value instanceof User || value.id;",
      // Where it answers false, TypeScript rules out the other class too.
      "const isKnown = (e: unknown): e is ApiError | DbError => e instanceof ApiError;",
      "const isKnown = (e: unknown): e is ApiError | DbError | IoError => e instanceof ApiError || e instanceof IoError;",
      "const isKnown = (e: unknown): e is ApiError | DbError => e instanceof ApiError || e instanceof ApiError;",
      // `instanceof` can't see what is in the map.
      "const isUsers = (value: unknown): value is Map<string, User> => value instanceof Map;",
      "function isUser(value: unknown): value is User { log(value); return value instanceof User; }",
      "function isUser(value: unknown): asserts value is User { return value instanceof User; }",
      "function isUser(value: unknown): value is User;",
      "type Guard = (value: unknown) => value is User;",
      "class User { isAdmin(): this is Admin { return this instanceof Admin; } }",
    ],
  },
  valid: [
    "const isAbortError = (e: unknown): e is DOMException => e instanceof DOMException;",
    "export function isAbortError(e: unknown): e is DOMException { return e instanceof DOMException; }",
    'const isAbortError = (e: unknown): e is DOMException => e instanceof DOMException && e.name === "AbortError";',
    "const isBusy = (e: unknown): e is ApiError => e instanceof ApiError && (e.status === 429 || e.status === 503);",
    "const files = found.filter((item): item is Found.File => item instanceof Found.File);",
    "const isKnown = (e: unknown): e is ApiError | DbError => e instanceof ApiError || e instanceof DbError;",
    "const isKnown = (e: unknown): e is ApiError | DbError => (e instanceof ApiError || e instanceof DbError) && e.status === 503;",
    "const isKnown = (e: unknown): e is DbError => e instanceof Error && e instanceof DbError;",
    "const isPromise = (value: unknown): value is Promise<unknown> => value instanceof Promise;",
    "const is = { bytes(value: unknown): value is Uint8Array { return value instanceof Uint8Array; } };",
  ],
});
forms("no-type-predicates", {
  options: [{ disallowIsHelpers: true }],
  invalid: { isHelper: ['const isDate = (value: unknown) => value instanceof Date || typeof value === "string";'] },
  valid: [
    "const isDate = (value: unknown): value is Date => value instanceof Date;",
    // Says less than the predicate above, and proves as much.
    "const isDate = (value: unknown) => value instanceof Date;",
    "const isDate = function (value: unknown) { return value instanceof Date; };",
    "function isDate(value: unknown): value is Date { return value instanceof Date; }",
  ],
});

forms("no-type-predicates", {
  options: [{ disallowIsHelpers: true }],
  invalid: {
    isHelper: [
      'function isText(value: unknown) { return typeof value === "string"; }',
      "const isList = (value: unknown) => Array.isArray(value);",
      'const isPoint = (value: object) => "x" in value && "y" in value;',
      "const isSlug = (text: string) => /^[a-z-]+$/.test(text) && !text.includes(`--`);",
      'function isShape(value) { if (typeof value !== "object") return false; if (value === null) { return false; } return "sides" in value; }',
      'const isOwn = (value) => Object.hasOwn(value, "id");',
    ],
  },
  valid: [
    // Asks about the business, not about a type.
    'const isOpen = (door: Door) => door.state === "open";',
    "const isKnown = (name: string) => NAMES.has(name);",
    'async function isUp(url: unknown) { return typeof url === "string"; }',
    "const isSame = (a: unknown, b: unknown) => typeof a === typeof b;",
    'const isOld = (age: unknown) => typeof age === "number" && age > 65;',
    "const isBelow = (value: number) => -value === LIMIT;",
    "const isFree = (seat: Seat) => findSeat(seat);",
    "const isFree = (seat: Seat) => seats.find(seat);",
    "const isEmpty = (value: unknown) => (value, true);",
    "function isDone(value: unknown) {}",
    'function isReady(value: unknown) { log(value); return typeof value === "string"; }',
    'function isReady(value: unknown) { if (load(value)) return true; return typeof value === "string"; }',
    'function isReady(value: unknown) { if (typeof value === "string") return load(value); return false; }',
    'function isReady(value: unknown) { if (typeof value === "string") { return load(value); } return false; }',
    'function isReady(value: unknown) { if (typeof value === "string") { log(value); return true; } return false; }',
    'function isReady(value: unknown) { if (typeof value === "string") log(value); return false; }',
    "function isReady(value: unknown) { return load(value); }",
    'const { isText } = checks; const text = (value: unknown) => typeof value === "string"; const isNew = 1;',
  ],
});

const chain = (branch: (at: number) => string): string =>
  `function name(kind) { ${Array.from({ length: 6 }, (_, at) => `if (${branch(at)}`).join(" else ")} }`;

forms("prefer-lookup-object", {
  invalid: {
    useLookup: [
      chain((at) => `kind === ${at}) return "${at}";`),
      chain((at) => `${at} === kind) { return "${at}"; }`),
      `${chain((at) => `kind === "k${at}") return ${at};`).slice(0, -1)} else return 7; }`,
      `${chain((at) => `kind === "k${at}") return ${at};`).slice(0, -1)} else { return 7; } }`,
    ],
  },
  valid: [
    // Five branches: a table is no shorter.
    chain((at) => `kind === ${at}) return "${at}";`).replace('if (kind === 0) return "0"; else ', ""),
    chain((at) => `kind === ${at}) return make(${at});`),
    chain((at) => `kind === ${at}) { count(); return ${at}; }`),
    chain((at) => `kind === ${at}) count();`),
    chain((at) => `kind === ${at} || other) return ${at};`),
    chain((at) => `${at === 3 ? "other" : "kind"} === ${at}) return ${at};`),
    chain((at) => `kind === LIMITS[${at}]) return ${at};`),
    `${chain((at) => `kind === "k${at}") return ${at};`).slice(0, -1)} else return make(kind); }`,
    `${chain((at) => `kind === "k${at}") return ${at};`).slice(0, -1)} else throw new Error(kind); }`,
    "function name(kind) { switch (kindOf(kind)) { case 1: return 1; case 2: return 2; case 3: return 3; case 4: return 4; case 5: return 5; case 6: return 6; } }",
    "function name(kind) { switch (kind) { case 1: return 1; case 2: return 2; case 3: return 3; case 4: return 4; case 5: return 5; case 6: return make(6); } }",
  ],
});

forms("prefer-lookup-object", {
  options: [{ minBranches: 3 }],
  invalid: {
    useLookup: [
      "function name(kind) { switch (kind) { case 1: return true; case 2: return false; case 3: return true; default: return false; } }",
    ],
  },
  valid: ["function name(kind) { switch (kind) { case 1: return 1; case 2: return 2; default: return 3; } }"],
});

const failing = (handler: string): string => `try { load(); } catch ${handler}`;

forms("require-catch-binding", {
  invalid: {
    unusedBinding: [
      failing("(error) { void error; }"),
      failing("(error) { show(); }"),
      failing('(error) { show({ error: "failed" }); }'),
      failing("(error) { show(state.error); }"),
      failing("(error) { class Failure { error = 1; } show(new Failure()); }"),
      failing("(error) { error: for (;;) { break error; } }"),
      failing("(error) { show(function error() {}); }"),
      failing("(error) { const text: error = 1; show(text); }"),
      // The inner name hides the outer one.
      failing("(error) { errors.map((error) => error.id); }"),
      failing("(error) { errors.map(({ id: error = 1, ...rest }) => error); }"),
      failing("({ message }) { show(); }"),
      failing("([first, ...others]) { show(); }"),
      failing("(error) { try { save(); } catch (error) { show(error); } }"),
    ],
    emptyCatch: [failing("(error) {}")],
  },
  valid: [
    failing("(error) { show({ error }); }"),
    failing("(error) { show({ [error]: 1 }); }"),
    failing("(error) { errors.map((other) => [error, other]); }"),
    failing("(error) { try { save(); } catch (other) { show(error, other); } }"),
    failing("(error) { show(error as Error); }"),
    failing("({ message = `none` }) { show(message); }"),
    failing("({}) { show(); }"),
    failing("{ /* The cache is cold: the next read fills it. */ }"),
  ],
});

const drizzle = (code: string): string => `import { drizzle, createPool } from "drizzle-orm/postgres"; ${code}`;

forms("no-tls-verify-off", {
  invalid: {
    tlsEnvDisabled: [
      'const off = "0"; process.env.NODE_TLS_REJECT_UNAUTHORIZED = off;',
      "process.env.NODE_TLS_REJECT_UNAUTHORIZED = 0;",
      'process.env.NODE_TLS_REJECT_UNAUTHORIZED = isStrict ? "1" : "0";',
      'process.env.NODE_TLS_REJECT_UNAUTHORIZED = given ?? "0";',
      // Bun reads this text as off too.
      'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "false";',
      "process.env.NODE_TLS_REJECT_UNAUTHORIZED = false;",
      'const { env } = require("node:process"); env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
      'spawn("node", ["job.js"], { env: { NODE_TLS_REJECT_UNAUTHORIZED: "0" } });',
    ],
    rejectUnauthorizedFalse: [
      "const isStrict = true; const agent = { rejectUnauthorized: !isStrict };",
      "const isLocal = true; const agent = { rejectUnauthorized: isLocal ? false : true };",
      "const agent = { rejectUnauthorized: isLocal ? false : false };",
      "const agent = { rejectUnauthorized: isLocal && false };",
      "const agent = { rejectUnauthorized: false || false };",
      "const agent = { rejectUnauthorized: 0 };",
      "agent.rejectUnauthorized = !1;",
    ],
    noopServerIdentity: [
      "const agent = { checkServerIdentity: () => {} };",
      "const agent = { checkServerIdentity: () => { return; } };",
      "const agent = { checkServerIdentity: function () { return undefined; } };",
      "const agent = { checkServerIdentity() { return null; } };",
      "const agent = { checkServerIdentity: () => void 0 };",
    ],
  },
  valid: [
    // With each of these the check stays on, in Node and in Bun.
    'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "";',
    "process.env.NODE_TLS_REJECT_UNAUTHORIZED = undefined;",
    "process.env.NODE_TLS_REJECT_UNAUTHORIZED = null;",
    'process.env.NODE_TLS_REJECT_UNAUTHORIZED = isStrict ? "1" : "2";',
    "process.env.NODE_TLS_REJECT_UNAUTHORIZED = before;",
    'report.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
    "const isStrict = false; const agent = { rejectUnauthorized: !isStrict };",
    "const isLocal = false; const agent = { rejectUnauthorized: isLocal ? false : true };",
    "const agent = { rejectUnauthorized: true && true };",
    "const agent = { rejectUnauthorized: true || isLocal };",
    "const agent = { rejectUnauthorized: false || isStrict };",
    "agent.rejectUnauthorized = isStrict;",
    "const agent = { checkServerIdentity: tls.checkServerIdentity };",
    "const agent = { checkServerIdentity: (host, cert) => pinned(host, cert) };",
    "const agent = { checkServerIdentity: (host, cert) => { check(host, cert); return undefined; } };",
  ],
});

forms("no-tls-verify-off", {
  options: [{ drizzleExplicitSsl: true }],
  invalid: {
    drizzleSslFromUrl: [
      drizzle("const db = drizzle(`postgres://${host}/app`);"),
      drizzle("const db = drizzle(process.env.DATABASE_URL);"),
      drizzle("const db = drizzle(import.meta.env.DATABASE_URL);"),
      drizzle("const db = drizzle({ connection: { host, port } });"),
      drizzle("const pool = createPool({ host });"),
    ],
  },
  valid: [
    drizzle('const db = drizzle({ connection: { host, ssl: "verify-full" } });'),
    drizzle("const db = drizzle({ connection: { host, ...tls } });"),
    // The caller of this function chose the address.
    drizzle("const db = drizzle(settings.url);"),
    drizzle("const db = drizzle(url);"),
    drizzle("const rows = sql(process.env.DATABASE_URL);"),
    "const db = drizzle(process.env.DATABASE_URL);",
  ],
});

const effect = (code: string): string => `import { Effect } from "effect";\n${code}`;
const inGen = (code: string): string => effect(`export const run = Effect.gen(function* () { ${code} });`);

forms("effect-error-channel", {
  invalid: {
    missingCatchMapper: [
      effect("export const a = Effect.tryPromise(() => load());"),
      effect("export const a = Effect.try(function () { return parse(text); });"),
      effect("export const a = Effect.tryPromise({ try: () => load() });"),
      'import * as E from "effect/Effect";\nexport const a = E.tryPromise(() => load());',
      'import { Effect as E } from "effect";\nexport const a = E.tryPromise(() => load());',
    ],
    untypedFail: [
      effect('export const a = Effect.fail("gone");'),
      effect("export const a = Effect.fail(`gone: ${id}`);"),
      effect('export const a = Effect.failSync(() => "gone");'),
      effect('export const a = Effect.failSync(() => { if (isOld) { return "old"; } return new Gone(); });'),
      effect("export const a = Effect.tryPromise({ try: () => load(), catch: (cause) => cause });"),
      effect("export const a = Effect.tryPromise({ try: () => load(), catch: (cause) => { return `x ${cause}`; } });"),
    ],
    swallowedError: [
      effect("export const a = Effect.catchAll(load, () => Effect.void);"),
      effect("export const a = Effect.catchAll(load, () => {});"),
      effect("export const a = Effect.catchAll(load, () => Effect.succeed());"),
      effect("export const a = Effect.catchAll(load, function () { return Effect.succeed(undefined); });"),
      effect("export const a = load.pipe(Effect.catch(() => Effect.void));"),
      effect("export const a = load.pipe(Effect.ignoreCause);"),
      effect("export const a = pipe(load, Effect.ignoreCause);"),
      effect("export const a = Effect.ignoreCause(load);"),
      effect("export const a = Effect.ignoreCause(load, { log: false });"),
    ],
    dieString: [effect('export const a = Effect.die("gone");'), effect("export const a = Effect.die(`gone: ${id}`);")],
    throwInGenerator: [
      inGen('throw new Error("gone");'),
      effect('export const load = Effect.fn("load")(function* () { throw new Error("gone"); });'),
      effect('export const load = Effect.fnUntraced(function* () { throw new Error("gone"); });'),
    ],
    throwInCallback: [
      effect('export const a = Effect.map(load, () => { throw new Error("gone"); });'),
      effect("export const a = Effect.try({ try: () => parse(text), catch: (cause) => { throw cause; } });"),
    ],
    yieldWithoutStar: [inGen("yield load;"), effect('export const a = Effect.fn("a")(function* () { yield load; });')],
    failWithoutReturn: [
      inGen("if (!user) { yield* Effect.fail(new Gone()); }"),
      inGen("if (!user) { yield* new GoneError(); }"),
    ],
    returnEffectInGenerator: [inGen("return Effect.succeed(1);")],
    nestedRun: [inGen("const a = Effect.runSync(load); yield* use(a);")],
    rejectingPromise: [
      effect("export const a = Effect.promise(() => fetch(url));"),
      effect("export const a = Effect.promise(function () { return db.select().from(users); });"),
      effect("export const a = Effect.promise(() => this.db.insert(users));"),
      effect("export const a = Effect.promise(async () => { const body = await res.json(); return body; });"),
    ],
    unboundedConcurrency: [
      effect('export const a = Effect.forEach(ids, (id) => fetch(url + id), { concurrency: "unbounded" });'),
      effect(
        'export const a = Effect.all([...ids, db.query.users.findFirst()], { concurrency: "unbounded", discard: true });',
      ),
    ],
    promiseConcurrencyInEffect: [
      inGen("const a = Promise.all([load(), save()]); yield* use(a);"),
      effect("export const a = Effect.promise(() => Promise.race(jobs));"),
    ],
    allOfMap: [effect("export const a = Effect.all(ids.map((id) => load(id)));")],
    onExitOnlyOnFailure: [
      effect("export const a = Effect.onExit(load, (exit) => (Exit.isSuccess(exit) ? Effect.void : log()));"),
      effect(
        "export const a = load.pipe(Effect.onExit((exit) => { return Exit.isSuccess(exit) ? Effect.void : log(); }));",
      ),
    ],
    floatingEffect: [effect('Effect.log("on");'), effect('Effect.log("on").pipe(Effect.delay("1 second"));')],
    testReturnsEffect: [
      effect('it("loads", () => Effect.succeed(1));'),
      effect('it("loads", () => { return Effect.succeed(1); });'),
      effect('it.only("loads", function () { return Effect.succeed(1); });'),
      effect("beforeAll(() => Effect.succeed(1));"),
    ],
    errorClass: [effect("class Gone extends Error {}\nexport const a = Effect.fail(new Gone());")],
  },
  valid: [
    effect("export const a = Effect.tryPromise(load, options);"),
    effect("export const a = Effect.tryPromise({ ...shared });"),
    effect("export const a = Effect.tryPromise(() => load()).pipe(Effect.mapError(toGone));"),
    effect("export const a = Effect.tryPromise({ try: () => load(), catch: toGone });"),
    effect("export const a = Effect.tryPromise({ try: () => load(), catch: (cause) => new Gone({ cause }) });"),
    // `as const` keeps the text as its own type, which a caller can match on.
    effect('export const a = Effect.fail("gone" as const);'),
    effect("export const a = Effect.fail();"),
    effect("export const a = Effect.failSync(makeGone);"),
    effect(
      'export const a = Effect.failSync(() => { const say = () => { return "gone"; }; return new Gone(say()); });',
    ),
    effect("export const a = Effect.catchAll(load, recover);"),
    effect("export const a = Effect.catchAll(load, () => { log(); return Effect.void; });"),
    effect("export const a = Effect.catchAll(load, () => Effect.succeed(0));"),
    effect("export const a = load.pipe(Effect.tapCause(log), Effect.ignoreCause);"),
    effect("export const a = Effect.ignoreCause(load, { log: true });"),
    effect("export const a = steps.concat(Effect.ignoreCause);"),
    effect("export const a = use(Effect.addFinalizer(() => Effect.ignoreCause(close)));"),
    effect('export const a = Effect.die(new Error("gone"));'),
    effect("export const a = [1].map(() => { throw new Error(); });"),
    effect("export const a = walk(function* () { yield 1; });"),
    effect("function* ids() { yield 1; }"),
    effect("export const o = { *[Symbol.iterator]() { yield 1; } };"),
    inGen("if (!user) { return yield* Effect.fail(new Gone()); }"),
    inGen("yield* Effect.fail(new Gone()).pipe(Effect.ignore);"),
    inGen("yield* new Job();"),
    effect("export const a = Effect.promise(load);"),
    effect("export const a = Effect.promise(() => fetch(url).then(read).catch(() => null));"),
    effect("export const a = Effect.promise(async () => { try { await fetch(url); } catch { return null; } });"),
    effect('export const a = Effect.promise(() => import("./a.ts"));'),
    effect("export const a = Effect.promise(() => list.select(1));"),
    // Each list is written out, so its length is the bound.
    effect('export const a = Effect.all([fetch(a), fetch(b)], { concurrency: "unbounded" });'),
    effect('export const a = Effect.all({ a: fetch(a), b: fetch(b) }, { concurrency: "unbounded" });'),
    effect("export const a = Effect.forEach(ids, (id) => fetch(url + id), { concurrency: 4 });"),
    effect("export const a = Effect.forEach(ids, (id) => fetch(url + id));"),
    effect("export const a = Effect.onExit(load, handler);"),
    effect("export const a = Effect.onExit(load, (exit) => log(exit));"),
    effect("export const a = Effect.onExit(load, (exit) => (isDone ? Effect.void : log(exit)));"),
    effect("export const a = Effect.onExit(load, (exit) => (Exit.isFailure(exit) ? Effect.void : log(exit)));"),
    effect("export const a = Effect.onExit(load, (exit) => { log(exit); return Effect.void; });"),
    effect("Effect.runPromise(load);"),
    effect('it("loads", () => Effect.runPromise(load));'),
    effect('it.effect("loads", () => Effect.succeed(1));'),
    effect('describe("load", () => { return Effect.succeed(1); });'),
    effect("export const a = render(() => { return Effect.succeed(1); });"),
    'import { Schema } from "effect";\nexport const a = Schema.String;',
  ],
});

forms("structured-logs", {
  invalid: {
    interpolatedLog: [
      "logger.info(`user ${id}`);",
      'logger.info("user " + id);',
      'logger.info(id + (" is " + state));',
      "logger.info({ id }, `user ${id}`);",
      'logger.info({ id }, "user " + id);',
      'Effect.log("user " + id);',
    ],
    sensitiveField: ["logger.info({ password });", 'Effect.logInfo("in", { ...rest, token });'],
    rawHeaders: ["logger.info({ headers: req.headers });"],
    rawUrl: ["logger.info({ url: c.req.url });"],
    noConsole: ["console.log({ id });"],
  },
  valid: [
    'logger.info("a" + "b");',
    "logger.info(first + second);",
    "logger.info(first - second);",
    'logger.info({ id }, "loaded");',
    "logger.info();",
    'logger[level]("user " + id);',
    'getLogger().info("user " + id);',
    'cart.info("user " + id);',
    'log("user " + id);',
    "logger.info({ url: error.request.url });",
  ],
});

forms("structured-logs", {
  options: [{ allowStructuredConsole: true, requiredFields: ["level", "message", ""] }],
  invalid: {
    missingRequiredField: [
      'console.log({ level: "info" });',
      'console.log({ "message": "in", [key]: 1 });',
      // Another file decides what a spread holds.
      'console.log({ ...ctx, level: "info" });',
      'const base = { level: "info" }; console.log({ ...base, id });',
    ],
    noConsole: ['console.log("in");', 'console.log({ level: "info", message: "in" }, id);'],
  },
  valid: [
    'console.log({ level: "info", message: "in" });',
    'console.log({ ...ctx, level: "info", message: "in" });',
    'const base = { level: "info" }; console.log({ ...base, message: "in" });',
  ],
});

forms("structured-logs", {
  options: [{ requiredOnError: ["err", ""] }],
  invalid: {
    missingErrorField: [
      'logger.error("payment failed");',
      'logger.error({ orderId }, "payment failed");',
      'logger.error("payment failed", { orderId });',
      'log.fatal({ orderId }, "no database");',
      'logger.error({ ...ctx }, "payment failed");',
      'logger.error(ctx, "payment failed");',
      'logger.error({ error }, "payment failed");',
      'const fields = { orderId }; logger.error(fields, "payment failed");',
      // Pino drops an error that comes after the message.
      'logger.error("payment failed", err);',
      'logger.error("payment failed", new Error("no card"));',
      "logger.error({ orderId }, err);",
      'logger.error(toView(order), "payment failed");',
      'logger.error(new Order(), "payment failed");',
    ],
  },
  valid: [
    'logger.error({ err, orderId }, "payment failed");',
    'logger.error({ ...ctx, err }, "payment failed");',
    'logger.error("payment failed", { err });',
    'const fields = { err }; logger.error(fields, "payment failed");',
    'const base = { err }; logger.error({ ...base, orderId }, "payment failed");',
    // Pino keeps an error that comes first under `err`.
    'logger.error(err, "payment failed");',
    'logger.error(error as Error, "payment failed");',
    'logger.error(dbError, "payment failed");',
    'logger.error(new Error("no card"), "payment failed");',
    'logger.error(new CardError(), "payment failed");',
    'logger.error(toError(problem), "payment failed");',
    'logger.error(errors.toError(problem), "payment failed");',
    'const failure = new Error("no card"); logger.error(failure, "payment failed");',
    'try { pay(); } catch (problem) { logger.error(problem, "payment failed"); }',
    'logger.warn({ orderId }, "retrying");',
    'cart.error("payment failed");',
    // Effect adds fields around the call: `Effect.annotateLogs`.
    'Effect.logError("payment failed");',
  ],
});
forms("structured-logs", {
  options: [{ allowStructuredConsole: true, requiredFields: ["message"], requiredOnError: ["err"] }],
  invalid: {
    missingErrorField: ['console.error({ message: "failed" });', 'console.error({ ...ctx, message: "failed" });'],
    missingRequiredField: ["console.error({ err });"],
  },
  valid: ['console.error({ message: "failed", err });', 'console.info({ message: "in" });'],
});
// It asks for the fields of an error, and not for an error in the fields.
forms("structured-logs", {
  options: [{ requiredOnError: ["orderId"] }],
  invalid: { missingErrorField: ['logger.error(err, "payment failed");'] },
});

const sqlOf = (code: string): string => `import { sql } from "drizzle-orm";\n${code}`;

forms("no-raw-sql-sinks", {
  invalid: {
    dynamicRawSql: [
      sqlOf("sql.raw(`name = ${name}`);"),
      sqlOf("const s = sql; s.raw(`name = ${name}`);"),
      sqlOf("const { raw } = sql; raw(`name = ${name}`);"),
      sqlOf('const { "raw": run } = sql; run(`name = ${name}`);'),
      sqlOf("const run = sql.raw; run(`name = ${name}`);"),
      'import { sql as s } from "drizzle-orm";\ns.raw(`name = ${name}`);',
    ],
    dynamicIdentifier: [
      sqlOf("export const f = (req) => sql.identifier(req.query.sort);"),
      sqlOf("const { identifier } = sql; export const f = (req) => identifier(req.query.sort);"),
      sqlOf("const id = sql.identifier; export const f = (req) => id(req.query.sort);"),
    ],
    rawExecute: [sqlOf('db.execute("SELECT 1");'), sqlOf('const text = "SELECT 1"; db.execute(text);')],
    dynamicDriverQuery: [
      'import pg from "pg";\nclient.query("SELECT id FROM users WHERE id = " + id);',
      'import postgres from "postgres";\nclient.query({ text: "SELECT id FROM users WHERE id = " + id });',
    ],
    interpolatedSql: [
      "const text = `-- by id\nSELECT id FROM users WHERE id = ${id}`;",
      "const text = `/* by id */ SELECT id FROM users WHERE id = ${id}`;",
      "const text = String.raw`SELECT id FROM users WHERE id = ${id}`;",
      "const run = db.query; run(`SELECT id FROM users WHERE id = ${id}`);",
      'const run = db.query; run("SELECT id FROM users WHERE id = " + id);',
      "class Rooms extends Agent { sql = String.raw; find(id) { return this.sql`SELECT id FROM rooms WHERE id = ${id}`; } }",
      'import { sql } from "noop-tag";\nconst text = sql`SELECT id FROM users WHERE id = ${id}`;',
      "const sql = String.raw; const text = sql`SELECT id FROM users WHERE id = ${id}`;",
    ],
  },
  valid: [
    sqlOf("sql`SELECT id FROM users WHERE id = ${id}`;"),
    sqlOf("db.execute(sql`SELECT id FROM users WHERE id = ${id}`);"),
    sqlOf('sql.raw("name");'),
    sqlOf("const { ...parts } = sql; use(parts);"),
    sqlOf("const { [key]: part } = sql; use(part);"),
    sqlOf("const [first] = sql; use(first);"),
    'import "drizzle-orm";\nrun();',
    'import * as orm from "drizzle-orm";\norm.eq(a, b);',
    'import pg from "pg";\nclient.query(sql`SELECT id FROM users WHERE id = ${id}`);',
    'import pg from "pg";\nclient.query("SELECT id FROM users WHERE id = $1", [id]);',
    "class Rooms extends Agent { find(id) { return this.sql`SELECT id FROM rooms WHERE id = ${id}`; } }",
    "Prisma.sql`SELECT id FROM users WHERE id = ${id}`;",
    // Text about a query, and comments that hold no query.
    "const text = `-- SELECT id FROM users WHERE id = ${id}`;",
    "const text = `/* SELECT id FROM users WHERE id = ${id}`;",
    "throw new QueryError(`SELECT id FROM users WHERE id = ${id}`);",
    "it(`SELECT id FROM users WHERE id = ${id}`, run);",
    "it.skip(`SELECT id FROM users WHERE id = ${id}`, run);",
    "expect(rows, `SELECT id FROM users WHERE id = ${id}`).toEqual([]);",
    "expect.soft(rows, `SELECT id FROM users WHERE id = ${id}`).toEqual([]);",
  ],
});

const nodeCrypto = (code: string): string => `import crypto from "node:crypto";\n${code}`;
const encrypt = (iv: string): string => nodeCrypto(`crypto.createCipheriv("aes-256-gcm", key, ${iv});`);

forms("no-weak-crypto", {
  invalid: {
    weakHash: [
      nodeCrypto('const token = crypto.createHash("md5").update(id).digest("hex");'),
      'import crypto = require("node:crypto");\nconst token = crypto.createHash("md5").update(id).digest("hex");',
      nodeCrypto('crypto.createHmac("sha1", key);'),
      nodeCrypto('crypto.pbkdf2Sync(password, salt, 600_000, 32, "sha1");'),
      nodeCrypto('crypto.createSign("RSA-SHA1");'),
      'const signature = await crypto.subtle.digest("SHA-1", bytes);',
      'const signature = await crypto.subtle.digest({ name: "SHA-1" }, bytes);',
      'const ALGORITHM = { name: "SHA-1" }; const signature = await crypto.subtle.digest(ALGORITHM, bytes);',
      'import { subtle } from "node:crypto";\nconst signature = await subtle.digest("SHA-1", bytes);',
      'const signature = new Bun.CryptoHasher("md5").update(bytes).digest("hex");',
      "const signature = Bun.MD5.hash(bytes);",
    ],
    fastHash: [
      nodeCrypto('const kept = crypto.createHash("sha256").update(password).digest("hex");'),
      nodeCrypto('const kept = crypto.hash("sha256", password);'),
      'const kept = await crypto.subtle.digest({ name: "SHA-256" }, new TextEncoder().encode(password));',
      'const kept = Bun.CryptoHasher.hash("sha256", password);',
    ],
    weakCipher: [nodeCrypto('crypto.createCipheriv("aes-256-ecb", key, null);')],
    deprecatedCreateCipher: [nodeCrypto('crypto.createCipher("aes-256-gcm", key);')],
    staticIv: [
      encrypt('"000000000000"'),
      encrypt("Buffer.alloc(12)"),
      encrypt('Buffer.from("000000000000")'),
      encrypt("Buffer.from([0, 0, 0])"),
      encrypt("new Uint8Array(12)"),
      encrypt("new Uint8Array([1, 2, 3])"),
      encrypt("Uint8Array.from([1, 2, 3])"),
      'await crypto.subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, key, bytes);',
      'await crypto.subtle.encrypt({ name: "AES-CTR", counter: new Uint8Array(16), length: 64 }, key, bytes);',
    ],
    shortKey: [
      nodeCrypto('crypto.generateKeyPairSync("rsa", { modulusLength: 1024 });'),
      'await crypto.subtle.generateKey({ name: "RSA-PSS", modulusLength: 1024 }, true, ["sign"]);',
    ],
    oldTls: ['tls.connect({ minVersion: "TLSv1" });', 'tls.DEFAULT_MIN_VERSION = "TLSv1.1";'],
  },
  valid: [
    nodeCrypto('const etag = crypto.createHash("md5").update(page).digest("hex");'),
    nodeCrypto("crypto.createHash(algorithm);"),
    nodeCrypto('crypto.generateKeyPairSync("rsa", options);'),
    nodeCrypto('crypto.generateKeyPairSync("rsa", { modulusLength: 3072 });'),
    nodeCrypto('crypto.generateKeyPairSync("ed25519");'),
    encrypt("crypto.randomBytes(12)"),
    encrypt("Buffer.from([a, b, c])"),
    encrypt("Buffer.from([])"),
    encrypt("Buffer.from(iv)"),
    encrypt("new Uint8Array(bytes)"),
    encrypt("Uint8Array.from(bytes)"),
    encrypt("makeIv()"),
    "const signature = await crypto.subtle.digest(algorithm, bytes);",
    'const signature = await crypto.subtle.digest({ hash: "SHA-1" }, bytes);',
    'const signature = await vault.subtle.digest("SHA-1", bytes);',
    "await crypto.subtle.encrypt(algorithm, key, bytes);",
    'await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);',
    'tls.connect({ minVersion: "TLSv1.2" });',
  ],
});

const shell = (code: string): string => `import cp from "node:child_process";\nimport path from "node:path";\n${code}`;
const onRequest = (code: string): string => shell(`app.get("/", (req) => { ${code} });`);

forms("no-shell-exec", {
  invalid: {
    noExec: [
      shell("cp.exec(`git show ${ref}`);"),
      shell("cp.exec(...parts);"),
      'import cp = require("child_process");\ncp.execSync(`git show ${ref}`);',
      'const { exec } = require("node:child_process");\nexec("git show " + ref);',
    ],
    noShellOption: [
      shell('cp.spawn("git", ["status"], { shell: true });'),
      shell('cp.spawn("git", { shell: "/bin/sh" });'),
      shell('cp.spawn("git", ["status"], { shell: isWindows });'),
    ],
    noDynamicShell: [
      shell('cp.spawn("sh", ["-c", `git show ${ref}`]);'),
      shell('cp.spawn("/bin/bash", ["-lc", `git show ${ref}`]);'),
      shell('cp.spawn("C:\\\\Windows\\\\cmd.exe", ["/c", `git show ${ref}`]);'),
      shell('cp.spawn("env", ["-i", "LANG=C", "sh", "-c", `git show ${ref}`]);'),
      'Bun.spawn(["sh", "-c", `git show ${ref}`]);',
      'Bun.spawn({ cmd: ["sh", "-c", `git show ${ref}`] });',
      "await Bun.$`bash -x -c ${script}`;",
      'await Bun.$`bash -c "echo ${name}"`;',
      'const SHELL = "bash";\nawait Bun.$`${SHELL} -c ${script}`;',
      'import { $ } from "bun";\nawait $`echo ${name} && sh -c ${script}`;',
    ],
    noRawShell: ["await Bun.$`git show ${{ raw: ref }}`;"],
    inputAsOption: [
      onRequest('cp.execFile("git", ["fetch", "origin", req.query.branch]);'),
      onRequest('cp.execFile("git", ["fetch", `${req.query.branch}`]);'),
      onRequest('cp.execFile("git", ["fetch", "" + req.query.branch]);'),
      onRequest('cp.execFile("git", ["fetch", String(req.query.branch)]);'),
      onRequest('cp.execFile("git", ["add", path.join("files", req.query.name)]);'),
      'Bun.serve({ fetch(req) { Bun.spawn(["git", "fetch", new URL(req.url).searchParams.get("branch")]); } });',
    ],
  },
  valid: [
    shell('cp.exec("git status");'),
    shell('cp.fork("./worker.js");'),
    shell('cp.spawn("git", ["status"], { shell: false });'),
    shell('cp.spawn("git", ["status"], { shell: undefined });'),
    shell('cp.spawn("git", ["status"], options);'),
    shell('cp.spawn("sh", ["-c"]);'),
    shell('cp.spawn("sh", ["-c", "git status"]);'),
    shell('cp.spawn("sh", args);'),
    shell('cp.spawn("env", [first, "-c", script]);'),
    shell('cp.spawn("env", ["LANG=C"]);'),
    shell('cp.spawn(program, ["-c", script]);'),
    shell('cp.spawn("sh", ["-c", \'echo "$1"\', "_", name]);'),
    onRequest('cp.execFile("git", ["fetch", "origin", "--", req.query.branch]);'),
    onRequest('cp.execFile("git", ["log", "-n", req.query.count]);'),
    onRequest('cp.execFile("git", ["fetch", `refs/heads/${req.query.branch}`]);'),
    onRequest('cp.execFile("git", ["add", path.resolve(req.query.name)]);'),
    onRequest('cp.execFile("git", ["add", path.join("/srv/files", req.query.name)]);'),
    onRequest('cp.execFile("git", ["clone", new URL(req.query.from).href]);'),
    "Bun.spawn(argv);",
    "Bun.spawn({ cwd });",
    "await Bun.$`git show ${ref}`;",
    'await Bun.$`git show ${{ raw: "HEAD" }}`;',
    "await Bun.$`bash -c 'echo hi' ${name}`;",
    'await Bun.$`bash -c "echo \\"hi\\"" ${name}`;',
    "await Bun.$`grep -c ${word}`;",
  ],
});

forms("no-sensitive-output", {
  invalid: {
    wholeEnv: ["console.log(process.env);", "c.json({ env });"],
    envSecret: ["console.log(process.env.STRIPE_API_KEY);", "logger.info(c.env.DB_PASSWORD);"],
    wholeRequest: [
      "console.log(req);",
      "console.log(c.req.raw);",
      "console.log(c.req.header());",
      "logger.info(Object.fromEntries(request.headers));",
      "logger.info(Object.fromEntries(request.headers.entries()));",
    ],
    rawUrlInLog: [
      "console.log(req.url);",
      "console.log(url.searchParams);",
      "console.log(new URL(address).search);",
      "console.log(location.href);",
    ],
    errorResponse: [
      "try { run(); } catch (e) { c.json({ text: e.message }); }",
      "try { run(); } catch (e) { c.json({ text: String(e) }); }",
      "try { run(); } catch (e) { c.json({ text: `Failed: ${e}` }); }",
      "try { run(); } catch (e) { const text = e.message; c.json({ text, again: 1 }); }",
      "try { run(); } catch (e) { if (isKnown(e)) c.json({ text: e.message }); }",
      "try { run(); } catch (e) { if (e instanceof TypeError) c.json({ text: e.message }); }",
      "try { run(); } catch (e) { res.status(500).json({ text: e.stack }); }",
      "try { run(); } catch (e) { new Response(e.message); }",
      "load().catch((e) => c.text(e.message));",
    ],
    sensitiveValue: [
      "console.log(password);",
      "console.log({ user: { password } });",
      "console.log([id, ...credentials]);",
      "console.log(isOn ? password : id);",
      "console.log(id, password ?? 1);",
      "console.log(`${id}: ${password}`);",
      "console.log(JSON.stringify({ password }));",
      "console.log(password.slice(0, 4));",
      "console.log(user.credentials.raw);",
      "const fields = { password }; logger.info(fields);",
      'c.get("logger").info(password);',
      "Effect.logInfo(password);",
      "process.stdout.write(password);",
      "this.res.json({ password });",
      "Response.json({ password });",
    ],
    bunDevelopmentServer: [
      "Bun.serve({ development: true, fetch });",
      "Bun.serve({ development: { hmr: true }, fetch });",
    ],
  },
  valid: [
    "console.log();",
    "console.log(String());",
    // What is said about a secret isn't the secret.
    "console.log(typeof password, !password, password === given, password in list);",
    "console.log({ hasPassword, passwordLength: password.length, token_type });",
    "console.log(Redacted.make(password), { password: Redacted.make(password) });",
    "console.log(isOn && id);",
    "const fields = { ...fields }; logger.info(fields);",
    "console[level](password);",
    "store.write(password);",
    "cart.json({ password });",
    'c.json({ password: "is too short" });',
    "try { run(); } catch (e) { console.log(e.message, String(e)); }",
    "try { run(); } catch (e) { if (e instanceof AppError) c.json({ text: e.message }); }",
    'function answer(error: "expired" | "used") { return c.json({ error }); }',
    "function answer(error: AppError) { return c.json({ text: error.message }); }",
    "Bun.serve({ development: true, error: answer, fetch });",
    "Bun.serve({ development: true, ...options });",
    "Bun.serve({ development: isLocal, fetch });",
    "Bun.serve(options);",
  ],
});

forms("no-sensitive-output", {
  options: [{ forbidErrorMessageInLogs: true, forbidErrorInResponses: false, sensitiveWords: ["Passport"] }],
  invalid: {
    errorTextInLog: [
      "try { run(); } catch (e) { console.log(e.message); }",
      "try { run(); } catch (e) { console.log(String(e)); }",
      "logger.error(err.stack);",
    ],
    sensitiveValue: ["console.log({ passport });"],
  },
  valid: ["console.log({ password });", "try { run(); } catch (e) { c.json({ text: e.message }); }"],
});

const db = (code: string): string => `import { eq } from "drizzle-orm";\nexport async function run() { ${code} }`;

forms("require-select-columns", {
  invalid: {
    fewColumns: [
      db("const rows = await db.select().from(users); return use(rows[0].name);"),
      db("const rows = await db.select().from(users); return rows.map((row) => row.name).length;"),
      db("const rows = await db.select().from(users); return rows.slice(0, 5).map((row) => row.name);"),
      db("const rows = await db.select().from(users); for (const row of rows) use(row.name);"),
      db("for (const { name } of await db.select().from(users)) use(name);"),
      db("const [{ name }] = await db.select().from(users); use(name);"),
      db("const [, second] = await db.select().from(users); use(second.name);"),
      db("const user = await db.query.users.findFirst(); use(user?.name);"),
      db("const user = await db.query.users.findFirst({ columns: { password: false } }); use(user!.name);"),
      db("const rows = await db.select({ ...getTableColumns(users) }).from(users); use(rows[0].name);"),
      db("const [row] = await db.insert(users).values(user).returning(); use(row.id);"),
      "export async function run() { const [row] = await tx.update(users).set(user).returning(); use(row.id); }",
    ],
    noColumns: [
      db("const rows = await db.select().from(users); return rows.length > 0;"),
      db("const [row] = await db.select().from(users); if (!row) return;"),
      db("const [row] = await db.select().from(users); return row ? 1 : 0;"),
      db("const [row] = await db.select().from(users); return row === undefined;"),
      db("const [row] = await db.select().from(users); return row && 1;"),
      db("await db.insert(users).values(user).returning();"),
    ],
    answered: [
      db("return c.json(await db.select().from(users));"),
      db("const rows = await db.select().from(users); return c.json({ rows });"),
      db("const user = await db.query.users.findFirst(); return c.json({ ...user, isNew });"),
      'import { eq } from "drizzle-orm";\nexport const loader = async () => { return { users: await db.select().from(users) }; };',
      'import { eq } from "drizzle-orm";\nexport const list = createServerFn().handler(async () => db.select().from(users));',
      'import { eq } from "drizzle-orm";\nexport async function list() { "use server"; return db.select().from(users); }',
      'import { eq } from "drizzle-orm";\nexport const route = { loader: () => db.select().from(users) };',
    ],
    returned: [db("const rows = await db.select().from(users); return rows;")],
  },
  valid: [
    db("const rows = await db.select().from(users); save(rows);"),
    db("const rows = await db.select().from(users); rows.sort(byName);"),
    db("const rows = await db.select().from(users); use(rows.length, rows[key]);"),
    db("const [row] = await db.select().from(users); use(row[key]);"),
    db("const [{ [key]: value }] = await db.select().from(users); use(value);"),
    db("const [{ name, ...rest }] = await db.select().from(users); use(rest);"),
    db("const rows = await db.select().from(users); rows.map(toView);"),
    db("db.select();"),
    db("const row = await users.findFirst(); use(row.name);"),
    db("const row = await db.users.findFirst(); use(row.name);"),
    db("const row = await db.query.users.findFirst(options); use(row.name);"),
    db("const row = await db.query.users.findFirst({ columns: { name: true } }); use(row.name);"),
    db("const [row] = await returning(); use(row.id);"),
    db("db[method](users);"),
    'import { eq } from "drizzle-orm";\nexport const rows = await db.select().from(users);',
    // No Drizzle in the file, and no name of one of its handles.
    "const row = await repo.query.users.findFirst(); use(row.name);",
    "const [row] = await repo.insert(user).returning(); use(row.id);",
  ],
});

forms("prefer-zod-validate", {
  invalid: {
    useValidate: [
      'import { z } from "zod";\nif (z.string().safeParse(value).success) run();',
      'import * as z from "zod/v4";\nif ((await User.safeParseAsync(value)).success) run();',
    ],
    useValidateMini: [
      'import * as z from "zod/mini";\nif (z.safeParse(User, value).success) run();',
      'import { z } from "zod/mini";\nif (z.safeParse(User, value).success) run();',
      'import { safeParse } from "zod/mini";\nif (safeParse(User, value).success) run();',
      'import { safeParseAsync as check } from "zod/v4-mini";\nif ((await check(User, value)).success) run();',
    ],
    legacyRecord: [
      'import { z } from "zod/v4";\nz.record(z.string());',
      'import * as z from "zod/v4";\nz.record(z.string());',
    ],
  },
  valid: [
    "if (User.safeParse(value).success) run();",
    'import { z } from "zod";\nconst parsed = User.safeParse(value);',
    'import { z } from "zod";\nif (send(value).success) run();',
    'import { z } from "zod";\nif (User.parse(value).success) run();',
    'import { z } from "zod";\nif (result.success) run();',
    'import { z } from "zod/v4";\nz.record(z.string(), z.number());',
    'import { z } from "zod/v4";\nz[kind](z.string());',
    'import { z } from "zod/v4";\nstore.record(value);',
  ],
});

forms("no-redacted-value", {
  invalid: {
    reveal: [
      'import { Redacted } from "effect";\nuse(Redacted.value(key));',
      'import * as Secret from "effect/Redacted";\nuse(Secret.value(key));',
      'import { value } from "effect/Redacted";\nuse(value(key));',
      'import * as E from "effect";\nuse(E.Redacted.value(key));',
      "Schema.encodeSync(Schema.Redacted(Schema.String))(key);",
    ],
    whole: [
      'import { Redacted } from "effect";\nconst open = Redacted;',
      'import { Redacted } from "effect";\nuse(Redacted[method](key));',
      'import { Redacted } from "effect";\nuse(Redacted.other(key));',
      'export * from "effect/Redacted";',
      'export { value } from "effect/Redacted";',
      'export { Redacted } from "effect";',
    ],
    dynamic: ['const secret = await import("effect/Redacted");', 'const secret = require("effect/Redacted");'],
  },
  valid: [
    'import { Redacted } from "effect";\nconst key = Redacted.make(text);',
    'import type { Redacted } from "effect";\nexport type Key = Redacted.Redacted<string>;',
    'import { type Redacted, Effect } from "effect";\nexport type Key = Redacted.Redacted<string>;',
    'import { Redacted } from "effect";\nexport interface Env { key: Redacted.Redacted<string> }',
    'import { Redacted } from "effect";\nconst names = { Redacted: 1 }; enum Kind { Redacted } use(Config.Redacted);',
    'export { Effect } from "effect";',
    'export * from "effect/Schema";',
    'export type { Redacted } from "effect/Redacted";',
    'export { type Redacted } from "effect/Redacted";',
    'export type { Redacted } from "effect";',
    'export type * from "effect/Redacted";',
    'const fs = require("node:fs");',
    "Schema.encodeSync(User)(user);",
  ],
});

const pgSchemaFile = (code: string): string =>
  `import { pgTable, pgSchema as schema, pgView } from "drizzle-orm/pg-core";\n${code}`;

forms("schema-table-exports", {
  filename: "src/db/schema.ts",
  invalid: {
    nonTableExport: [
      pgSchemaFile("export const now = 1;"),
      pgSchemaFile("export const users = makeTable({});"),
      pgSchemaFile("export const users = tools.table({});"),
      pgSchemaFile("export function find() {}"),
      pgSchemaFile("export let users;"),
      pgSchemaFile("export const table = pgTable;"),
      pgSchemaFile('export const query = pgTable("users", {}).select();'),
      pgSchemaFile('export { find } from "../queries.ts";'),
      pgSchemaFile('export { id } from "./columns.ts";'),
      pgSchemaFile('export * from "drizzle-orm/pg-core";'),
      pgSchemaFile('export * from "./columns.ts";'),
    ],
    defaultExport: [pgSchemaFile("export default pgTable({});")],
  },
  valid: [
    pgSchemaFile('export const users = pgTable("users", {});'),
    pgSchemaFile('export const users = pgTable.withRLS("users", {});'),
    pgSchemaFile('export const users = pgView("users", {}).existing();'),
    pgSchemaFile('const auth = schema("auth"); export const users = auth.table.withRLS("users", {});'),
    pgSchemaFile('export const auth = schema("auth"); export const users = auth.table("users", {});'),
    pgSchemaFile('const auth = schema("auth"); export const kinds = auth.enum("kinds", ["a"]);'),
    pgSchemaFile("export type User = typeof users.$inferSelect; export interface Row { id: string }"),
    pgSchemaFile("type User = string; export type { User };"),
    pgSchemaFile("export declare const users: Table;"),
    pgSchemaFile('export * from "./orders.ts"; export { users } from "./users.ts"; export type * from "../types.ts";'),
    pgSchemaFile("const { length } = [1]; const size = length;"),
    'import * as orm from "drizzle-orm";\nimport zod from "zod";',
  ],
});

const PG = `import { defineRelationsPart, sql } from "drizzle-orm";
import { pgMaterializedView, pgPolicy, pgSchema, pgTable, pgTableCreator, pgView } from "drizzle-orm/pg-core";
import { users } from "./users.ts";
import { db } from "../db.ts";
`;
const MYSQL = 'import { mysqlSchema, mysqlTableCreator, mysqlView } from "drizzle-orm/mysql-core";\n';
const SQLITE = 'import { sqliteTableCreator, sqliteView } from "drizzle-orm/sqlite-core";\n';
const ACTIVE = "(qb) => qb.select().from(users).where(eq(users.isActive, true))";

// What defines a view, a policy or a table in code, and not in the database.
forms("schema-table-exports", {
  filename: "src/db/schema.ts",
  valid: [
    `${PG} export const active = pgView("active").as(${ACTIVE});`,
    `${PG} export const active = pgView("active", { id: text("id") }).as(sql\`SELECT id FROM users\`);`,
    `${PG} export const active = pgView("active").with({ securityInvoker: true }).as(${ACTIVE});`,
    `${PG} export const daily = pgMaterializedView("daily").using("heap").with({ fillfactor: 90 }).tablespace("fast").withNoData().as(${ACTIVE});`,
    `${PG} export const auth = pgSchema("auth"); export const active = auth.view("active").as(${ACTIVE});`,
    `${PG} export const auth = pgSchema("auth"); export const daily = auth.materializedView("daily").withNoData().as(${ACTIVE});`,
    `${PG} import { auth } from "./auth.ts"; export const active = auth.view("active").as(${ACTIVE});`,
    `${PG} export const own = pgPolicy("own", { for: "select" }).link(users);`,
    `${PG} export const teams = pgTable("teams", {}).enableRLS();`,
    `${PG} export const createTable = pgTableCreator((name) => \`shop_\${name}\`); export const carts = createTable("carts", {});`,
    `${PG} const createTable = pgTableCreator((name) => \`shop_\${name}\`); export const carts = createTable("carts", {}).enableRLS();`,
    `${PG} export const userRelations = defineRelationsPart({ users }, (r) => ({ users: { carts: r.many.carts() } }));`,
    `${MYSQL} export const active = mysqlView("active").algorithm("merge").sqlSecurity("invoker").withCheckOption("cascaded").as(${ACTIVE});`,
    `${MYSQL} export const shop = mysqlSchema("shop"); export const carts = shop.table("carts", {});`,
    `${MYSQL} export const createTable = mysqlTableCreator((name) => name); export const carts = createTable("carts", {});`,
    `${SQLITE} export const active = sqliteView("active").as(${ACTIVE});`,
    `${SQLITE} export const createTable = sqliteTableCreator((name) => name); export const carts = createTable("carts", {});`,
  ],
  invalid: {
    nonTableExport: [
      // A query, however it ends.
      `${PG} export const active = db.select().from(users).as("active");`,
      `${PG} export const active = db.$with("active").as(${ACTIVE});`,
      `${PG} export const rows = await pgView("active").as(${ACTIVE}).findMany();`,
      `${PG} export const own = pgPolicy("own").link(users).run();`,
      // The function that makes the names, and a method of a creator that is not Drizzle's.
      `${PG} export const nameOf = (name) => \`shop_\${name}\`;`,
      `${PG} const createTable = makeCreator(); export const carts = createTable("carts", {});`,
      `${PG} const createTable = pgTableCreator((name) => name); export const make = createTable;`,
      'import { pgView } from "./views.ts"; export const active = pgView("active").as(build);',
      'const shop = mysqlSchema("shop"); export const carts = shop.table("carts", {});',
    ],
  },
});

forms("schema-table-exports", {
  filename: "src/db/columns.ts",
  valid: ["export const id = () => uuid();"],
});

const modules = { filename: "src/modules/cart/index.ts", options: [{ roots: ["", "src/modules/"] }] };

forms("deep-module-boundaries", {
  ...modules,
  invalid: {
    internalImport: [
      'import { price } from "../orders/internal/price.ts";',
      'export { price } from "../orders/internal/price.ts";',
      'const { price } = await import("../orders/internal/price.ts");',
      // Told apart by the first letter.
      'import { price } from "../dart/internal/price.ts";',
    ],
    directoryImport: ['import { order } from "../orders";', 'import { order } from "../orders/";'],
    crossModuleFixture: [
      'import { order } from "../orders/tests/fixtures.ts";',
      'import { order } from "./tests/fixtures.ts";',
      'import { order } from "../orders/internal/price.test.ts";',
    ],
    reexportAllInternal: ['export * from "./internal/price.ts";'],
  },
  valid: [
    'import { order } from "../orders/index.ts";',
    'import { price } from "./internal/price.ts";',
    'import pg from "pg";',
    'import { log } from "../../log.ts";',
    'import { log } from "../../../../../log.ts";',
    'import { all } from "..";',
    "export const total = 1;",
    "const load = await import(name);",
  ],
});

forms("deep-module-boundaries", {
  ...modules,
  filename: "src/modules/cart/tests/cart.test.ts",
  invalid: { testInternalImport: ['import { price } from "../internal/price.ts";'] },
  valid: ['import { order } from "./deep/fixtures.ts";', 'import { cart } from "../index.ts";'],
});

forms("deep-module-boundaries", {
  ...modules,
  filename: "src/modules/helpers.ts",
  invalid: { looseFile: ["export const a = 1;"] },
});

forms("deep-module-boundaries", {
  filename: "src/modules/helpers.ts",
  options: [{ roots: ["src/modules"], allowLooseFiles: true, allowDirectoryImports: true, allowTestInternal: true }],
  valid: ["export const a = 1;", 'import { order } from "./orders";'],
});

forms("require-image-dimensions", {
  invalid: {
    missingDimensions: [
      "<img src={src} />",
      "<img src={src} width={10} />",
      '<img src={src} className="rounded" />',
      '<img src={src} className={"rounded"} />',
      '<img src={src} className={cn("rounded", tone)} />',
      "<img src={src} xlink:href={src} hidden />",
    ],
    lazyHighPriority: ['<img src={src} width={10} height={10} loading={"lazy"} fetchPriority="high" />'],
  },
  valid: [
    "<img src={src} width={10} height={10} />",
    "<img {...props} />",
    '<img src={src} className="absolute inset-0" />',
    '<img src={src} className={cn("size-4", tone)} />',
    '<img src={src} class="hero" />',
    '<div className="size-4 overflow-hidden"><img src={src} className="rounded" /></div>',
    "<svg.img />",
    "<svg:img />",
  ],
});

const journey = { filename: "e2e/cart.spec.ts" };

forms("no-mocked-api-in-journeys", {
  ...journey,
  invalid: {
    mockedApi: [
      'await page.route("**/api/cart", (route) => route.fulfill({ json: [] }));',
      "await page.route(/\\/api\\/cart/, (route) => route.fulfill({ json: [] }));",
      "await page.route(`${base}/api/cart`, (route) => route.fulfill({ json: [] }));",
      // The app itself, or any site.
      ...[
        String.raw`/^https?:\/\/[^/]+\/api\/cart/`,
        String.raw`/^http:\/\/localhost:3000\/api\/cart/`,
        String.raw`/^http:\/\/127\.0\.0\.1:3000\/api\/cart/`,
        String.raw`/http:\/\/127\.0\.0\.1:3000\/api\/cart/`,
        String.raw`/^https:\/\/(?:localhost|app\.example\.com)\/api\/cart/`,
        String.raw`/^\/api\/cart$/`,
        String.raw`/\/\/[^/]+\/api\/cart/`,
      ].map((pattern) => `await page.route(${pattern}, (route) => route.fulfill({ json: [] }));`),
      'await context.route("http://localhost:3000/api/cart", (route) => route.fulfill());',
      'await page.route("**/api/cart", answer);',
      'await page.route("**/api/cart", ({ fulfill }) => fulfill());',
      'await page.route("**/api/cart", (route) => route.continue({ headers: {} }));',
      'await page.route("**/api/cart", (route) => route.other());',
      'await page.route("**/api/cart", (route) => answer(route));',
    ],
  },
  valid: [
    'await page.route("**/api/cart", (route) => route.abort());',
    'await page.route("**/api/cart", (route) => route.fulfill({ status: 503 }));',
    'await page.route("**/api/cart", (route) => route.continue());',
    'await page.route("**/api/cart", async (route) => { const response = await route.fetch(); const json = await response.json(); await route.fulfill({ response, json: { ...json, late: true } }); });',
    'await page.route("https://cdn.example.com/api/a.js", (route) => route.fulfill());',
    ...[
      String.raw`/^https:\/\/stripe\.com\/api\/v1/`,
      String.raw`/^https?:\/\/api\.stripe\.com\/api\/v1/`,
      String.raw`/^https:\/\/(?:[\w-]+\.)?stripe\.com:443\/api\//`,
      String.raw`/https:\/\/stripe\.com\/api\/v1/`,
    ].map((pattern) => `await page.route(${pattern}, (route) => route.fulfill());`),
    'await page.route("**/*.png", (route) => route.abort());',
    "await page.route(isApi, answer);",
    "await page.route();",
    'app.route("/api/cart", cart);',
    'getPage().route("/api/cart", answer);',
    'page.goto("/api/cart");',
  ],
});

const mocksCart = 'await page.route("**/api/cart", (route) => route.fulfill({ json: [] }));';
for (const filename of [
  "tests/journeys/cart.ts",
  "src/cart-e2e.ts",
  "cart.e2e.mjs",
  String.raw`C:\\shop\\E2E\\cart.ts`,
]) {
  forms("no-mocked-api-in-journeys", { filename, invalid: { mockedApi: [mocksCart] }, valid: [] });
}
for (const filename of ["src/e2etools/cart.ts", "src/cart.e2e.ts.snap.ts", "src/e2e.ts"]) {
  forms("no-mocked-api-in-journeys", { filename, invalid: {}, valid: [mocksCart] });
}

const mocks = (setup: string, pattern: string): string =>
  `${setup} await page.route(${pattern}, (route) => route.fulfill({ json: [] }));`;
forms("no-mocked-api-in-journeys", {
  ...journey,
  invalid: {
    mockedApi: [
      mocks('const url = "**/api/**";', "url"),
      mocks("const url = /\\/api\\/cart/;", "url"),
      mocks('const api = "**/api";', "`${api}/cart`"),
      mocks('const api = "**/api";', 'api + "/cart"'),
      mocks('const app = "http://localhost:3000"; const url = `${app}/api/cart`;', "url"),
      // The part that comes from somewhere else could be any site, and ours is one.
      mocks("", 'baseURL + "/api/cart"'),
      mocks('const version = "v1";', "`/api/${version}/cart`"),
      mocks("", '"**/api/files/report.pdf"'),
      mocks("", '"**/shop/api/cart"'),
      // A dev server serves the app's own API client: another one in its place answers every call.
      mocks("", '"**/src/api/client.ts?*"'),
      // The file is in the query, and the answer comes from the API.
      mocks("", '"**/api/export?file=a.png"'),
      mocks("", '"**/api/export#a.png"'),
      mocks("", String.raw`/\/api\/export\?file=a\.png$/`),
      // `.js` with more after it is `.json` too.
      mocks("", '"**/api/*.json"'),
      mocks("", '"**/api/*.js*"'),
      mocks("", String.raw`/\/api\/.*\.js/`),
    ],
  },
  valid: [
    mocks('const url = "https://stripe.com/api/v1/charges";', "url"),
    mocks('const stripe = "https://stripe.com";', "`${stripe}/api/v1/charges`"),
    mocks('const stripe = "https://stripe.com";', 'stripe + "/api/v1/charges"'),
    mocks('const url = "**/*.png";', "url"),
    // A file that the site serves, and a page about the API.
    mocks("", '"**/api/logo.png"'),
    mocks("", String.raw`/\/api\/.*\.js$/`),
    mocks("", '"**/api/logo.png?v=1"'),
    mocks("", '"**/api/logo.png*"'),
    mocks("", '"**/api/client.js?*"'),
    mocks("", String.raw`/\/api\/logo\.png/`),
    mocks("", String.raw`/\/api\/logo\.png(?:\?.*)?$/`),
    mocks("", String.raw`/\/api\/client\.js(\?|$)/`),
    mocks("", '"**/docs/api/orders"'),
    // Its callers know the pattern.
    "export const answer = (page, url) => page.route(url, (route) => route.fulfill({ json: [] }));",
  ],
});

forms("no-mocked-api-in-journeys", {
  ...journey,
  options: [{ apiPrefixes: ["/rpc/"] }],
  invalid: {
    mockedApi: [
      'await page.route("**/rpc/cart", (route) => route.fulfill());',
      mocks('const url = "**/rpc/cart";', "url"),
    ],
  },
  valid: ['await page.route("**/api/cart", (route) => route.fulfill());'],
});

forms("no-pending-disabled", {
  invalid: {
    pendingDisabled: [
      "<Button disabled={save.isPending} onClick={() => save.mutate()} />",
      "<Button disabled={save.isPending} loading={save.isPending} onClick={() => save.mutate()} />",
      '<Button disabled={save.isPending || !name} loading={save.isPending && isOn} type="submit" />',
      '<Button disabled={save.isPending} loading="lazy" onClick={() => save.mutate()} />',
      "<form><input disabled={isSaving} /></form>",
      "<fieldset disabled={isSaving}><button /></fieldset>",
    ],
  },
  valid: [
    "<Button disabled={save.isPending} loading={remove.isPending} onClick={() => remove.mutate()} />",
    "<Button disabled={!isPending} onClick={() => save.mutate()} />",
    "<Button disabled onClick={() => save.mutate()} />",
    '<Button disabled="disabled" onClick={() => save.mutate()} />',
    "<Button disabled={isLocked} onClick={() => save.mutate()} />",
    "<input disabled={isSaving} />",
    "<fieldset disabled={isSaving}><p /></fieldset>",
    "<ui.Panel disabled={isSaving} />",
  ],
});

const zlib = (code: string): string => `import zlib from "node:zlib";\nimport { promisify } from "node:util";\n${code}`;
const fflate = (code: string): string => `import * as fflate from "fflate";\n${code}`;

forms("bounded-decompress", {
  invalid: {
    unboundedDecompress: [
      zlib("zlib.gunzipSync(bytes);"),
      zlib("zlib.gunzipSync(bytes, { maxOutputLength: Infinity });"),
      zlib("zlib.gunzipSync(bytes, { maxOutputLength: +Infinity });"),
      zlib("zlib.gunzipSync(bytes, { maxOutputLength: null });"),
      zlib("zlib.gunzipSync(bytes, { maxOutputLength: undefined });"),
      zlib("zlib.gunzip(bytes, done);"),
      zlib("zlib.gunzip(bytes, { level: 1 }, done);"),
      zlib("const gunzip = promisify(zlib.gunzip); await gunzip(bytes);"),
      'import zlib = require("zlib");\nzlib.inflateSync(bytes);',
    ],
    unboundedFflate: [
      fflate("fflate.gunzipSync(bytes);"),
      fflate("fflate.gunzipSync(bytes, { out: undefined });"),
      fflate("fflate.gunzip(bytes, done);"),
      fflate("fflate.gunzip(bytes, { consume: true }, done);"),
      'import fflate = require("fflate");\nfflate.unzlibSync(bytes);',
    ],
    unboundedWebStream: [
      'const stream = new DecompressionStream("gzip");',
      'use(new DecompressionStream("gzip"));',
      'body.pipeThrough(new globalThis.DecompressionStream("gzip"));',
      'new Response(body.pipeThrough(new DecompressionStream("gzip"))).text();',
    ],
    unboundedNodeStream: [zlib("body.pipe(zlib.createGunzip());"), zlib("const stream = zlib.createGunzip();")],
  },
  valid: [
    zlib("zlib.gunzipSync(bytes, { maxOutputLength: MAX });"),
    zlib("zlib.gunzip(bytes, { maxOutputLength: MAX }, done);"),
    zlib("const gunzip = promisify(zlib.gunzip); await gunzip(bytes, { maxOutputLength: MAX });"),
    zlib("body.pipe(zlib.createGunzip()).pipe(limit);"),
    zlib("await pipeline(body, zlib.createGunzip(), limit, file);"),
    zlib("zlib.gzipSync(bytes);"),
    zlib('zlib.gunzipSync("fixed");'),
    fflate("fflate.gunzipSync(bytes, { out });"),
    fflate("fflate.gunzipSync(bytes, { ...options });"),
    fflate("fflate.gunzipSync(bytes, options);"),
    fflate("fflate.gunzip(bytes, { out }, done);"),
    fflate("fflate.gzipSync(bytes);"),
    'body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(limit);',
    'new CompressionStream("gzip");',
  ],
});

forms("drizzle-write-needs-where", {
  invalid: {
    updateMissingWhere: [
      "db.update(users).set({ name });",
      "db.update(users).set({ name }).where();",
      "db.update(users).set({ name }).where(undefined);",
      "db.update(users).set({ name }).where(null);",
      "db.update(users).set({ name }).where(id ? eq(users.id, id) : undefined);",
      "db.update(users).set({ name }).where(id && eq(users.id, id));",
      "const where = undefined; db.update(users).set({ name }).where(where);",
      "function save(where?: SQL) { return db.update(users).set({ name }).where(where); }",
    ],
    deleteMissingWhere: [
      "db.delete(users);",
      "this.db.delete(users);",
      "getDb().delete(users);",
      "ctx.getDb().delete(users);",
      "store.delete(users).returning();",
      "store.delete(users)?.returning();",
      "db.delete(users).where(and(a ? eq(users.id, a) : undefined));",
    ],
  },
  valid: [
    "db.update(users).set({ name }).where(eq(users.id, id));",
    "const write = db.update(users); write.set({ name }).where(eq(users.id, id));",
    "const write = db.delete(users); write.where(eq(users.id, id));",
    "function save(where?: SQL) { if (!where) return; return db.update(users).set({ name }).where(where); }",
    "map.set(key, value);",
    "cache.update.set(value);",
    "make().set({ name });",
    "hash.update(a, b).set({ name });",
    'hash.update("a").set({ name });',
    'cache.delete("key");',
    "cache.delete(users);",
    "kvDb.delete(id);",
    "(0, drop)[0].delete(users);",
  ],
});

const onKey = (code: string): string => `export function save(key: string, value: string) { ${code} }`;

forms("no-dynamic-member-write", {
  invalid: {
    dynamicWrite: [
      onKey("el[key] = value;"),
      onKey("[el[key]] = [value];"),
      onKey("({ value: el[key] } = given);"),
      onKey("({ value: el[key] = 1 } = given);"),
      onKey("[...el[key]] = given;"),
      onKey("({ ...el[key] } = given);"),
      onKey("el[key]++;"),
      onKey("for (el[key] of list) run();"),
      onKey("for (el[key] in list) run();"),
      onKey("getElement()[key] = value;"),
      onKey("const table: Table = load(); table[key] = value;"),
      onKey("el[isOn ? key : other] = value;"),
    ],
  },
  valid: [
    onKey("el.name = value;"),
    onKey('el["name"] = value;'),
    onKey("const table = {}; table[key] = value;"),
    onKey("const table: Record<string, string> = load(); table[key] = value;"),
    onKey("const table: { [name: string]: string } = load(); table[key] = value;"),
    onKey("const at = `/v1/${key}`; el[at] = value; el[at] = value;"),
    onKey('el[isOn ? "a-" + key : "b-" + key] = value;'),
    onKey("[name, , { other }] = given;"),
    onKey("for (const own in el) el[own] = value;"),
    onKey("for (const own of Object.keys(el)) el[own] = value;"),
    onKey("for (const [own] of Object.entries(el)) el[own] = value;"),
  ],
});

const timers = (code: string): string => `import timers, { setTimeout as sleep } from "node:timers/promises";\n${code}`;

forms("no-real-time-wait-in-tests", {
  invalid: {
    realTimeWait: [
      "await new Promise((resolve) => setTimeout(resolve, 500));",
      "await new Promise((resolve) => setTimeout(() => { look(); resolve(); }, 500));",
      "await new Promise((resolve) => setInterval(resolve, 500));",
      "await new Promise((resolve) => setInterval(() => resolve(), 500));",
      "await new Promise((resolve, reject) => setTimeout(() => { if (bad) throw new Error(); resolve(); }, 500));",
      timers("await sleep(500);"),
      timers("await timers.setTimeout(500);"),
      timers("for await (const _ of timers.setInterval(500)) look();"),
      "const { wait } = scheduler; await wait(500);",
      "const { wait: pause, yield: other } = scheduler; await pause(500);",
      "const pause = scheduler.wait; await pause(500);",
      "await Bun.sleep(500);",
      "vi.useFakeTimers(); Bun.sleepSync(500);",
    ],
    networkIdle: ['await page.goto(url, { waitUntil: "networkidle" });'],
    ignoredTimeout: ["await save.isVisible({ timeout: 500 });"],
    oneShotAssertion: ["expect(await save.isVisible()).toBe(true);", "expect.soft(await save.isEnabled()).toBe(true);"],
  },
  valid: [
    timers("await sleep(0);"),
    "await Promise.race([load(), new Promise((_, reject) => setTimeout(() => reject(new Error()), 500))]);",
    "await new Promise((resolve, reject) => { setTimeout(() => { throw new Error(); }, 500); load().then(resolve); });",
    "await new Promise((resolve, reject) => { setTimeout(reject, 500); load().then(resolve); });",
    timers("await sleep(20); expect(calls).not.toHaveBeenCalled();"),
    timers("await sleep(20); expect(calls).toBeUndefined();"),
    timers("await sleep(20); expect(calls).toHaveLength(0);"),
    timers("await sleep(20); expect(calls).toEqual([]);"),
    "const poke = setInterval(() => look(), 5);",
    "new Promise((resolve) => setInterval(look, 5));",
    "const { ...parts } = scheduler;",
    "const { yield: other } = scheduler;",
    "function run(scheduler) { const { wait } = scheduler; return wait(500); }",
    "expect(await load()).toBe(true);",
    "expect(await isVisible()).toBe(true);",
    "expect(await save.text()).toBe(1);",
    "await save.isVisible();",
    'import "node:timers";',
    "vi.useFakeTimers(); new Promise((resolve) => setTimeout(resolve, 500));",
  ],
});

forms("no-style-assertions", {
  invalid: {
    styleAssertion: [
      "expect(card).toHaveClass();",
      "expect(card).toHaveClass(/bg-red/);",
      'expect(css.includes(".card:hover")).toBe(true);',
      "expect(css.match(/@media print/)).toBeTruthy();",
      "expect(css).toMatch(/color: red;/);",
      'expect(html).toContain("border-top-color: red;");',
      'expect(html).toContain("p-4 md:flex");',
      'expect(html).toContain("order-first p-4" as string);',
    ],
  },
  valid: [
    'css.includes(".card:hover");',
    // What a stylesheet hands to others, such as a theme that a caller picks.
    'expect(css).toContain("--brand: #fff;");',
    'expect(html).toContain("--accent:#ffd400;");',
    'expect(html).toContain("--text-color:#ffd400;");',
    'expect(html).toContain("--name:");',
    "expect(html).toContain('style=\"--accent:#ffd400;\"');",
    "expect(html).toMatch(/--accent:\\s*#ffd400;/);",
    'assert(html.includes("--accent:#ffd400;"));',
    "expect(root.outerHTML).toMatch(/--gap-lg: 2rem;/);",
    "expect(text).toContain();",
    'expect(text).toContain("  ");',
    "expect(text).toContain(wanted);",
    "expect(list).toContain(4);",
    'expect(list)[matcher]("p-4");',
    'expect.soft("p-4");',
    'expect(html).toContain("flex");',
    // Text of a page, and generated code.
    'expect(alert).toContain("Error: no name; try again");',
    'expect(output).toContain("id: string; name: string;");',
  ],
});

// The same assertion without `expect()` around it, or with a pattern in the place of a text.
forms("no-style-assertions", {
  invalid: {
    styleAssertion: [
      'assert(html.includes("bg-red-500"));',
      'assert(!html.includes("bg-red-500"));',
      'assert.ok(html.includes("bg-red-500"));',
      'assert.equal(html.includes("bg-red-500"), true);',
      'expect.soft(html.includes("bg-red-500")).toBe(true);',
      "assert(html.match(/min-h-14/));",
      "assert.match(html, /min-h-14/);",
      "assert.doesNotMatch(button.className, /min-h-14/);",
      'assert.include(html, "bg-red-500");',
      "const found = html.match(/min-h-14/); expect(found).not.toBeNull();",
      'const isRed = html.includes("bg-red-500"); assert(isRed);',
      String.raw`expect(html.match(/\bmin-h-14\b/)).toBeTruthy();`,
      "expect(html).toMatch(/min-h-14|min-h-16/);",
      String.raw`expect(html).toMatch(/(?:^|\s)p-4(?:\s|$)/);`,
      String.raw`expect(html).toMatch(/bg-\[#fff\]/);`,
      String.raw`expect(html).toMatch(/bg-\(--brand\)/);`,
      'expect(html).toMatch(/class="[^"]*w-full[^"]*aspect-video/);',
    ],
  },
  valid: [
    'const isRed = html.includes("bg-red-500"); paint(isRed);',
    'if (html.includes("bg-red-500")) paint();',
    'const lines = rows.filter((row) => row.includes("p-4")); assert(lines);',
    'assert(headers.includes("content-type"));',
    "assert.match(line, /end-to-end/);",
    "assert.match(html, wanted);",
    "assert.match(html);",
    'assert.equal(html, "p-4");',
    'store.include(html, "bg-red-500");',
    String.raw`expect(html).toMatch(/<code[^>]*class="language-shell"/);`,
    String.raw`expect(html).toMatch(/w-\d+/);`,
  ],
});
describe("no-style-assertions (a pattern's classes)", () => {
  it("keeps the classes, and nothing around them", () => {
    const classes = (source: string) => classesInPattern(source).split(" ").filter(Boolean);
    expect(classes('class="[^"]*w-full[^"]*aspect-video')).toEqual(["w-full", "aspect-video"]);
    expect(classes(String.raw`(?:^|\s)bg-\[#fff\](?:\s|$)`)).toEqual(["bg-[#fff]"]);
  });
  it.each(["[^", "[", "(?", "\\", ".*", "class=", "class"])("reads 80,000 times `%s` at once", (part) => {
    const start = performance.now();
    classesInPattern(part.repeat(80_000));
    expect(performance.now() - start).toBeLessThan(500);
  });
});
// English and HTTP have hyphens too, and share their first words with Tailwind.
const WORDS_WITH_HYPHENS = [
  "content-type",
  "content-length",
  "content-security-policy",
  "self-service",
  "self-hosted",
  "top-rated",
  "top-level",
  "bottom-line",
  "left-handed",
  "right-click",
  "start-up",
  "end-user",
  "end-to-end",
  "from-scratch",
  "via-proxy",
  "to-do",
  "to-be-announced",
  "me-too",
  "text-based",
  "text-only",
  "border-crossing",
  "ring-fenced",
  "fill-in",
  "size-dependent",
  "gap-year",
  "object-oriented",
  "object-storage",
  "select-one",
  "scale-out",
  "tracking-number",
  "leading-edge",
  "text-1",
  // Names that tests of public projects look for.
  "content-placeholder-rect",
  "object-src",
  "text-delta",
  "from-first",
  "pt-BR",
  "pl-PL",
  "shadow-ban",
  "items-per-page",
  "transition-period",
  "cursor-based",
  "opacity-free",
  "w-9-form",
  "p-value",
  "h-index",
  "z-score",
  "m-commerce",
  "hidden content-type",
];
const CLASS_LISTS = [
  "p-4",
  "-mt-2",
  "p-px",
  "px-2.5",
  "w-1/2",
  "w-full",
  "h-dvh",
  "max-w-screen-lg",
  "max-w-7xl",
  "m-auto",
  "size-4",
  "gap-x-2",
  "text-sm",
  "text-2xl",
  "text-center",
  "text-red-500",
  "text-muted-foreground",
  "text-[13px]",
  "bg-red-500",
  "bg-red-500/50",
  "bg-primary",
  "bg-white",
  "bg-(--brand)",
  "border-2",
  "border-b",
  "border-border",
  "border-dashed",
  "ring-1",
  "ring-offset-2",
  "rounded-lg",
  "rounded-t-md",
  "shadow-md",
  "opacity-50",
  "font-bold",
  "leading-tight",
  "tracking-wide",
  "items-center",
  "justify-between",
  "self-start",
  "content-center",
  "object-cover",
  "overflow-hidden",
  "cursor-pointer",
  "pointer-events-none",
  "select-none",
  "top-0",
  "left-1/2",
  "inset-0",
  "z-50",
  "end-4",
  "from-sky-400",
  "via-transparent",
  "to-pink-500/50",
  "to-90%",
  "grid-cols-3",
  "col-span-2",
  "col-span-full",
  "transition-colors",
  "duration-200",
  "ease-in-out",
  "animate-spin",
  "scale-95",
  "rotate-45",
  "aspect-video",
  "hover:bg-red-500",
  "md:hover:p-4",
  "dark:text-white",
  "group-hover:opacity-100",
  "flex p-4",
  "order-2",
  // A name of the theme beside a sure class.
  "text-ink p-4",
  "text-ink/50",
  "bg-white/[0.03]",
  "justify-self-end",
];
forms("no-style-assertions", {
  invalid: { styleAssertion: CLASS_LISTS.map((list) => `expect(html).toContain("${list}");`) },
  valid: WORDS_WITH_HYPHENS.map((text) => `expect(text).toContain("${text}");`),
});
forms("no-style-assertions", {
  options: [{ matchers: ["toEqual"] }],
  invalid: { styleAssertion: ['expect(names).toEqual("p-4");'] },
  valid: ['expect(card).toHaveClass("p-4");'],
});

/** `raw` is text that the program didn't write: the rule leaves its own text alone. */
const kept = (code: string): string => `const raw = localStorage.getItem("draft") ?? ""; ${code}`;
forms("no-unguarded-throwing-builtin", {
  invalid: {
    unguarded: [
      kept("export const read = () => globalThis.JSON.parse(raw);"),
      kept("export const read = () => window.atob(raw);"),
      // The program is past the `try` before these run.
      kept("export function read() { try { return rows.map(async () => JSON.parse(raw)); } catch { return []; } }"),
      kept("export function read() { try { return later(() => JSON.parse(raw)); } catch { return null; } }"),
      kept("export function* read() { yield JSON.parse(raw); }"),
      kept("export function read() { try { load(); } catch { return JSON.parse(raw); } }"),
      kept("export function read() { try { return JSON.parse(raw); } finally { close(); } }"),
      // Nothing awaits it inside the `try`.
      kept(
        "const read = async () => JSON.parse(raw); export function run() { try { return read(); } catch { return null; } }",
      ),
      kept("const read = () => (raw === '' ? read() : JSON.parse(raw)); read();"),
      kept("export const read = () => Effect.sync(() => JSON.parse(raw));"),
      kept("export const read = () => Effect.map({ try: () => JSON.parse(raw) });"),
      kept("export const read = () => run({ try: () => JSON.parse(raw) });"),
      kept("export const reader = { try: () => JSON.parse(raw) };"),
    ],
  },
  valid: [
    kept("export const read = () => Effect.try({ try: () => JSON.parse(raw), catch: toError });"),
    kept("export const read = () => Effect.try(() => JSON.parse(raw));"),
    kept("export function read() { try { return (() => JSON.parse(raw))(); } catch { return null; } }"),
    kept("export function read() { try { return rows.map(() => JSON.parse(raw)); } catch { return []; } }"),
    kept(
      "const read = async () => JSON.parse(raw); export async function run() { try { return (await read()!) as Row; } catch { return null; } }",
    ),
    kept("export const read = (JSON: Reader) => JSON.parse(raw);"),
    kept("export const read = (atob: Reader) => atob(raw);"),
    kept("export const read = () => reader.parse(raw);"),
    kept("export const read = () => makeReader()(raw);"),
    "export const read = (raw: string) => JSON.parse(raw);",
  ],
});

const appendOnly = [{ tables: ["auditEvents"], sqlTables: ["ledger"] }];
forms("no-append-only-writes", {
  options: appendOnly,
  invalid: {
    immutableWrite: [
      "db.update(auditEvents).set({ a: 1 });",
      "db.delete(schema.auditEvents);",
      "sql`UPDATE audit_events SET a = ${a}`;",
      'sql`UPDATE users SET a = 1; DELETE FROM ONLY "Ledger"`;',
      "sql`MERGE INTO public.ledger USING next ON true WHEN MATCHED THEN DELETE`;",
      'sql.raw("TRUNCATE ledger");',
      "sql.raw(`DELETE FROM ledger WHERE id = ${id}`);",
      "sql`INSERT INTO ledger (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET a = 2`;",
      "sql`WITH a AS (INSERT INTO totals (a) VALUES (1)) INSERT INTO ledger (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET a = 2`;",
    ],
    immutableUpsert: [
      "db.insert(auditEvents).values(row).onConflictDoUpdate(change);",
      "(db.insert(auditEvents) as Insert).values(row)!.onConflictDoUpdate(change);",
    ],
  },
  valid: [
    "db.insert(auditEvents).values(row);",
    "db.insert(auditEvents).values(row).onConflictDoNothing();",
    "run(db.insert(auditEvents).values(row));",
    "db.update(users).set({ a: 1 });",
    "db.update();",
    "db.delete(tables[0]);",
    "db[method](auditEvents);",
    "remove(auditEvents);",
    "sql`WITH a AS (INSERT INTO ledger (a) VALUES (1) RETURNING a) INSERT INTO totals (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET a = 2`;",
    "sql`SELECT 'it''s UPDATE ledger' -- DELETE FROM ledger`;",
    "sql`SELECT 1 /* DELETE FROM ledger`;",
    "sql.raw(text);",
    'text.raw("DELETE FROM ledger");',
    "log`DELETE FROM ledger`;",
    "db.sql`DELETE FROM ledger`;",
  ],
});
forms("no-append-only-writes", {
  options: [{ sqlTables: ["ledger"], sqlTags: ["query"] }],
  invalid: { immutableWrite: ["query`DELETE FROM ledger`;"] },
  valid: ["sql`DELETE FROM ledger`;"],
});
forms("no-append-only-writes", { valid: ["db.delete(auditEvents);", "sql`DELETE FROM ledger`;"] });

forms("no-zoom-lock", {
  invalid: {
    zoomLock: [
      '<meta name="viewport" content={"width=device-width, user-scalable=no"} />',
      "<meta name={`viewport`} content={`width=${width}, maximum-scale=1.0`} />",
      '<META NAME=" Viewport " CONTENT="user-scalable=0" />',
      'export const viewport = "width=device-width, maximum-scale=1";',
      'export const head = `<meta name="viewport" content="width=${width}, user-scalable=no">`;',
      '<Head viewport="width=device-width, maximum-scale=0.5" />',
    ],
  },
  valid: [
    "<meta {...props} />",
    '<meta name="viewport" />',
    '<meta name="viewport" content />',
    '<meta name="viewport" content={content} />',
    '<meta name="viewport" content="width=device-width, maximum-scale=5" />',
    '<meta name={kind} content="user-scalable=no" />',
    '<meta xlink:name="viewport" content="user-scalable=no" />',
    '<Next.Meta name="viewport" content="width=device-width" />',
    'const note = "maximum-scale=1 is a bad idea";',
  ],
});

forms("react-effect-discipline", {
  invalid: {
    missingCleanup: [
      "useEffect(() => { setInterval(tick, 1000); return; }, []);",
      "useEffect(() => { setInterval(tick, 1000); return undefined; }, []);",
      "useEffect(() => { setInterval(tick, 1000); return void 0; }, []);",
      "useEffect(() => { setInterval(tick, 1000); return null; }, []);",
      "useEffect(() => void setInterval(tick, 1000), []);",
      "React.useLayoutEffect(function () { new ResizeObserver(measure).observe(el); }, [el]);",
      "useEffect(() => { setInterval(() => { return stop; }, 1000); }, []);",
    ],
    missingDeps: [
      'useEffect(() => { fetch("/api/user"); });',
      "useEffect(() => { new WebSocket(url); }, undefined);",
      "useEffect(() => { setCount(count + 1); });",
    ],
  },
  valid: [
    "useEffect(() => store.subscribe(listener), []);",
    "useEffect(() => { const id = setInterval(tick, 1000); if (isOn) return () => clearInterval(id); return () => clearInterval(id); }, []);",
    "useEffect();",
    "useEffect(run, []);",
    "useEffect(() => {});",
    "useEffect(run);",
    "Preact.useEffect(() => { setInterval(tick, 1000); }, []);",
  ],
});

const openApi = (code: string): string => `import { createRoute } from "@hono/zod-openapi"; ${code}`;
forms("require-openapi-routes", {
  invalid: {
    rawRead: [
      openApi("const body = await c.req.json();"),
      openApi("const body = await c.req.raw.json();"),
      openApi("const body = await req.text();"),
      openApi('const id = c["req"].query("id");'),
    ],
    rawVerb: [openApi('app.get("/users", list);'), openApi('app.on("PURGE", "/cache", purge);')],
    missingBodyRequired: [
      openApi("createRoute({ request: { body: { content } } });"),
      openApi("createRoute({ request: { body: { content, required: false } } });"),
      'import { createRoute as route } from "@hono/zod-openapi"; route({ request: { body: { content } } });',
    ],
  },
  valid: [
    openApi("createRoute({ request: { body: { content, required: true } } });"),
    openApi("createRoute({ request: { body: { ...body, content } } });"),
    openApi("createRoute({ request: { body } });"),
    openApi("createRoute({ request });"),
    openApi("createRoute(config);"),
    openApi("createRoute();"),
    openApi("const answer = await response.json();"),
    openApi("const answer = await raw.json();"),
    openApi("const answer = await (await load()).json();"),
    openApi('app.get("/users");'),
    openApi('cache.get("users", load);'),
    openApi('app[verb]("/users", list);'),
    openApi("list();"),
    'import { app } from "./app"; app.get("/users", list); c.req.json();',
  ],
});
forms("require-openapi-routes", {
  options: [{ requireOpenapiVerbs: false, forbidRawRequestReads: false, requireBodyFlag: false }],
  valid: [
    openApi('app.get("/users", list);'),
    openApi("c.req.json();"),
    openApi("createRoute({ request: { body: { content } } });"),
  ],
});

forms("database-clock", {
  invalid: {
    appClock: [
      "db.insert(orders).values({ paidAt: new Date() });",
      "db.insert(orders).values([{ paidAt: new Date() }]);",
      "db.insert(orders).values(row).onConflictDoUpdate({ target: orders.id, set: { paidAt: new Date() } });",
      "db.update(orders).set({ paidAt: isPaid ? new Date() : null });",
      "db.update(orders).set({ paidAt: isPaid ? null : new Date() });",
      "db.update(orders).set({ paidAt: given ?? new Date() });",
      'db.update(orders).set({ "paidAt": (new Date()) as Date });',
    ],
    txStartClock: [
      "db.update(orders).set({ paidAt: sql`now()` });",
      "db.update(orders).set({ paidAt: sql`CURRENT_TIMESTAMP + make_interval(days => ${days})` });",
    ],
    nonCreationDefaultNow: [
      'timestamp("updated_at").defaultNow();',
      'timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();',
      'pg.timestamp("updated_at").notNull().defaultNow().$type<Date>();',
    ],
  },
  valid: [
    "db.update(orders).set({ paidAt: new Date(paid), paidOn: new Date(), ...rest, [column]: new Date() });",
    "db.update(orders).set({ paidAt: sql`clock_timestamp()`, isLateAt: sql`${orders.dueAt} < now()` });",
    "db.update(orders).set({ paidAt: text`now()`, sentAt: db.sql`now()` });",
    "db.update(orders).set({ paidAt });",
    "save({ paidAt: new Date() });",
    "const row = { paidAt: new Date(), nested: { set: { paidAt: new Date() } } };",
    'timestamp("created_at").notNull().defaultNow();',
    "timestamp().defaultNow();",
    "column.defaultNow();",
    "defaultNow();",
  ],
});
forms("database-clock", {
  options: [
    { columnSuffix: "_at", clockIdentifier: "readClock()", allowDefaultNowColumns: ["seen_at"], sqlTags: ["q"] },
  ],
  invalid: {
    appClock: ["db.update(orders).set({ paid_at: new Date() });"],
    txStartClock: ["db.update(orders).set({ paid_at: q`now()` });"],
    nonCreationDefaultNow: ['timestamp("created_at").defaultNow();'],
  },
  valid: ["db.update(orders).set({ paidAt: new Date(), paid_at: sql`now()` });", 'timestamp("seen_at").defaultNow();'],
});

forms("safe-telemetry-keys", {
  invalid: {
    highCardinalityKey: [
      'span.setAttribute("user.email", email);',
      'Effect.annotateCurrentSpan("email", email);',
      "Effect.annotateCurrentSpan({ email });",
      'Effect.annotateSpans(program, "email", email);',
      "Effect.annotateSpans(program, { email });",
      'Effect.withSpan("send", { attributes: { email } });',
      'Effect.withSpan(program, "send", { attributes: { email } });',
      'Metric.tagged("user_id", id);',
      'Metric.tagged(sent, "user_id", id);',
      "Metric.taggedWithLabels(sent, { user_id: id });",
      "Metric.withAttributes(sent, { user_id: id });",
      "sent.withAttributes({ email });",
      "this.sentCounter.add(1, { request_uuid: id });",
      "counter.labels({ user_id_hash: hash }).inc();",
    ],
  },
  valid: [
    'span.setAttribute("user_id", id);',
    'span.setAttribute("email.domain", domain);',
    "span.setAttribute(key, email);",
    "span.setAttribute();",
    "span[method]({ email });",
    "annotate({ email });",
    'Effect.withSpan("send", { attributes });',
    'Effect.withSpan("send", { root: true, ...rest });',
    'Metric.tagged("route", "email");',
    "counter.inc();",
    "counter.add(1, labels);",
    "counter.add(1, { ...labels, method });",
    "list.add({ user_id: id });",
    "readMeter().add(1, { user_id: id });",
  ],
});

forms("no-tanstack-query-void-query-fn", {
  invalid: {
    voidQueryFn: [
      "useQuery({ queryKey, queryFn: async () => { await load(); } });",
      "useQuery({ queryKey, queryFn: () => undefined });",
      "useQuery({ queryKey, queryFn: () => void load() });",
      "useQuery({ queryKey, queryFn() { return; } });",
      "useQuery({ queryKey, queryFn: function () { return undefined; } });",
      "query.queryOptions({ queryKey, queryFn: () => { rows.map((row) => { return row; }); } });",
    ],
  },
  valid: [
    "useQuery({ queryKey, queryFn: async () => { await load(); return null; } });",
    "useQuery({ queryKey, queryFn: () => { throw new Error(); } });",
    "useQuery({ queryKey, queryFn: load });",
    "useQuery({ queryKey });",
    "useQuery(options);",
    "useQuery();",
    "useMutation({ mutationFn: () => {}, queryFn: () => {} });",
  ],
});

forms("no-unconditional-self-recursion", {
  invalid: {
    unconditionalRecursion: [
      "function run() { run(); }",
      "async function run() { await run(); }",
      "async function run() { return run(); }",
      "const run = function again() { return again(); };",
      "const run = () => { const next = run(); return next; };",
      "function run() { log(); return run() + 1; }",
    ],
  },
  valid: [
    "export default function () { return run(); }",
    "rows.map(() => run());",
    "const { run } = () => run();",
    "declare function run(): void;",
    "function run() { throw new Error(); run(); }",
    "function run() { return; run(); }",
    "function run() { for (const row of rows) return row; return run(); }",
    "const run = () => { const again = () => run(); return again; };",
    "const run = () => { const { run } = tools; return run(); };",
    // After a real pause the stack is empty again: a worker that polls for ever.
    "async function poll() { await step(); await sleep(1000); return poll(); }",
    "async function poll() { const wait = await step(); void poll(); }",
  ],
});

forms("drizzle-no-outer-db-in-tx", {
  invalid: {
    outerDbInTx: [
      "db.transaction(async (tx) => { await db.insert(users).values(row); });",
      "db.transaction(async (tx = db) => { await db.query.users.findMany(); });",
      "db.transaction(async ({ rollback }) => { await db.insert(users).values(row); });",
      "db.transaction(async () => { await save(db); });",
      "this.db.transaction(async function (tx) { await save({ ...rest, db: this.db }); });",
      "db.transaction(async (tx) => { await save(...db); });",
      "db.transaction(async (tx) => { await tx.transaction(async (inner) => { await tx.insert(users); }); });",
      "withRetries(async (tx) => { await tx.insert(users); await db.insert(users); });",
    ],
  },
  valid: [
    "db.transaction(async (tx) => { await tx.insert(users).values(row); });",
    "db.transaction(async (tx) => { await db[method](users); await db.query; await db.insert; });",
    "db.transaction(async (tx) => { console.log(db); await save(db, tx); await rows[0].insert(users); });",
    "db.transaction(async (tx) => { await save(rows[0], ...rest, {}); });",
    "db.transaction(run);",
    "(await connect()).transaction(async (tx) => { await db.insert(users); });",
    "Effect.gen(function* () { yield* (db.transaction((tx) => save(db)))!; });",
    "db.transaction((tx) => save(db)).pipe(Effect.orDie);",
    "db.transaction((tx) => { return Effect.andThen(db.insert(users), done); });",
    "withRetries(async (tx) => { const db = drizzle(tx); await tx.insert(users); await db.insert(users); });",
    "pay(async (tx) => { await tx.send(); await db.insert(users); });",
    "retry(3, async (row) => { await db.insert(users); });",
    "db.insert(users);",
  ],
});

// Every way to call a function that a module gives.
forms("no-shell-exec", {
  invalid: {
    noExec: [
      shell("cp.exec.call(null, `git show ${ref}`);"),
      shell("cp.exec.apply(null, [`git show ${ref}`]);"),
      shell("cp.exec.apply(null, parts);"),
      shell("Reflect.apply(cp.exec, null, [`git show ${ref}`]);"),
      shell("cp.exec.bind(null)(`git show ${ref}`);"),
      shell("cp.exec.bind(null, `git show ${ref}`)();"),
      shell("const run = cp.exec.bind(null); run(`git show ${ref}`);"),
      shell("const run = cp.exec; const again = run; again(`git show ${ref}`);"),
      shell("const again = cp; again.exec(`git show ${ref}`);"),
      shell("const { exec = other } = cp; exec(`git show ${ref}`);"),
      shell("(0, cp.exec)(`git show ${ref}`);"),
      'import { promisify } from "node:util"; import { exec } from "node:child_process"; const run = promisify(exec); const again = run; await again(`git show ${ref}`);',
      'import { promisify } from "node:util"; import { exec } from "node:child_process"; await promisify(exec)(`git show ${ref}`);',
      'import util from "node:util"; import { exec } from "node:child_process"; await util.promisify(exec)(`git show ${ref}`);',
      'require("node:child_process").exec(`git show ${ref}`);',
      'const exec = (await import("node:child_process")).exec; exec(`git show ${ref}`);',
      'const load = createRequire(import.meta.url); load("node:child_process").exec(`git show ${ref}`);',
    ],
  },
  valid: [
    shell("Reflect.apply(run, null, [`git show ${ref}`]);"),
    shell("run.call(null, `git show ${ref}`); run.apply(null, [ref]); run.bind(null)(ref);"),
    shell("const exec = run.bind(null); exec(`git show ${ref}`);"),
    shell("function show(cp: Tools) { cp.exec(`git show ${ref}`); }"),
    shell("const { [name]: exec, ...rest } = cp; exec(ref);"),
    shell("cp[method](`git show ${ref}`);"),
    'import { exec } from "node:child_process"; function show(exec: Run) { exec(`git show ${ref}`); }',
    "import cp = Tools.Process; cp.exec(`git show ${ref}`);",
    'import cp = require("./process"); cp.exec(`git show ${ref}`);',
    'const { exec } = require("./process"); exec(`git show ${ref}`);',
  ],
});

forms("no-boolean-sort-comparator", {
  invalid: {
    booleanComparator: [
      "rows.sort((a, b) => a > b);",
      "rows.toSorted((a, b) => (a.at < b.at) as never);",
      "rows.sort(function (a, b) { return a.at >= b.at; });",
    ],
  },
  valid: [
    "rows.sort((a, b) => a - b);",
    "rows.sort((a, b) => { if (a > b) return 1; return -1; });",
    "rows.sort((a, b) => { log(a > b); });",
    "rows.sort((a) => a > 1);",
    "rows.sort(byName);",
    "rows.sort();",
    "sort((a, b) => a > b);",
    "rows.filter((a, b) => a > b);",
  ],
});

forms("use-tanstack-query-stable-client", {
  invalid: {
    unstableClient: [
      "function App() { const client = new QueryClient(); return <Provider client={client} />; }",
      "const App = () => { const client = new QueryClient(); return <Provider client={client} />; };",
      "const App = memo(() => { const client = new QueryClient(); return <Provider client={client} />; });",
      "const App = React.memo(React.forwardRef((props, ref) => <Provider client={new QueryClient()} />));",
      "export default memo(function App() { return <Provider client={new QueryClient()} />; });",
      "function App() { const load = useCallback(() => new QueryClient(), []); }",
    ],
  },
  valid: [
    "const client = new QueryClient();",
    "function App() { const [client] = useState(() => new QueryClient()); }",
    "function App() { const [client] = React.useState(new QueryClient()); }",
    "function App() { const client = useMemo(() => makeClient(new QueryClient()), []); }",
    "function createClient() { return new QueryClient(); }",
    "const ClientLive = Layer.sync(Client, () => new QueryClient());",
    "export default () => new QueryClient();",
    "function App() { return new Map(); }",
  ],
});

forms("no-write-only-collection", {
  invalid: {
    writeOnlyCollection: [
      "function f() { const seen = new Set(); seen.add(1); seen.delete(1); }",
      "function f() { const rows = []; rows.push(1); }",
      "function f() { const byId = new Map(); byId.set(1, 2); }",
    ],
  },
  valid: [
    "const seen = new Set(); seen.add(1);",
    "export const seen = new Set(); seen.add(1);",
    "function f() { const seen = new Set(); }",
    "function f() { const seen = new Set(); seen.add(1); return seen.has(1); }",
    "function f() { const rows = []; return rows.push(1); }",
    "function f() { const rows = []; const { push } = rows; rows.push; }",
    "function f() { const rows = load(); rows.push(1); }",
    "function f() { const list = new List(); list.push(1); }",
    "function f() { const [rows] = [[]]; rows.push(1); }",
    "function f() { const rows = `a`; rows.push(1); }",
  ],
});

const effectTry = (body: string): string => `import { Effect } from "effect"; ${body}`;
forms("try-holds-only-io", {
  invalid: {
    parsedInTry: [
      effectTry("Effect.tryPromise({ try: async () => Schema.decodeUnknownSync(Row)(await load()), catch: toError });"),
      'import * as Effect from "effect/Effect"; Effect.tryPromise({ try: async () => Schema.decodeUnknownSync(Row)(await load()), catch: toError });',
      'import * as Fx from "effect/Effect"; Fx.tryPromise(async () => Schema.decodeUnknownSync(Row)(await load()));',
    ],
  },
  valid: [
    effectTry("Effect.tryPromise({ try: () => load(), catch: toError });"),
    effectTry("run({ try: async () => Schema.decodeUnknownSync(Row)(await load()) });"),
    effectTry("const io = { try: async () => Schema.decodeUnknownSync(Row)(await load()) };"),
    effectTry("Effect[method]({ try: async () => Schema.decodeUnknownSync(Row)(await load()) });"),
    "Effect.tryPromise({ try: () => load(), catch: toError });",
  ],
});

forms("effect-no-legacy-v3", {
  invalid: {
    staleServiceMap: ['import * as ServiceMap from "effect/ServiceMap";', 'import { ServiceMap } from "effect";'],
    staleTag: [
      'import { Effect } from "effect"; class Db extends Effect.Tag("Db")() {}',
      'import { Context as Ctx } from "effect"; const Db = Ctx.GenericTag("Db");',
      'import { Context } from "effect"; class Db extends Context.Tag("Db")() {}',
    ],
  },
  valid: [
    'class Db extends Context.Tag("Db")() {}',
    'import { Effect } from "effect"; Effect[name]; load().Tag; Other.Tag("Db");',
    'import { Tag } from "./tags"; Tag.Tag("Db");',
  ],
});

forms("no-case-mismatched-compare", {
  invalid: {
    mismatchedCase: [
      'if (name.toLowerCase() === "ADMIN") allow();',
      'if ("admin" !== name.toUpperCase()) deny();',
      'if (name.toLocaleLowerCase() == "Admin") allow();',
      'if (name.toLocaleUpperCase() === "admin") allow();',
      'if (name.toLowerCase().includes("Admin")) allow();',
    ],
  },
  valid: [
    'if (name.toLowerCase() === "admin") allow();',
    'if (name.toLocaleLowerCase("tr") === "I") allow();',
    'if (name.toLowerCase() > "ADMIN") allow();',
    'if (toLowerCase(name) === "ADMIN") allow();',
    'if (name.trim() === "ADMIN") allow();',
    'includes("ADMIN");',
  ],
});

forms("no-constant-lookup", {
  invalid: {
    freshLiteralLookup: ["if (rows.includes({ id: 1 })) stop();", "if (rows.indexOf([1]) > 0) stop();"],
    absurdLengthCompare: [
      "if (rows.length < 0) stop();",
      "if (0 > rows.length) stop();",
      "if (rows.length >= 0) stop();",
    ],
    absurdIndexOfCompare: [
      "if (name.indexOf('a') < -1) stop();",
      "if (name.lastIndexOf('a') >= -1) stop();",
      "if (name.search(/a/) < -1) stop();",
      "if (-1 > name.indexOf('a')) stop();",
      "if (-1 <= name.indexOf('a')) stop();",
    ],
  },
  valid: [
    "if (rows.length === 0) stop();",
    "if (rows.count < 0) stop();",
    "if (name.indexOf('a') > -1) stop();",
    "if (-1 < name.indexOf('a')) stop();",
    "if (indexOf('a') < -1) stop();",
    "if (name.at('a') < -1) stop();",
    "if (rows.includes(row)) stop();",
  ],
});

forms("no-confusable-identifiers", {
  invalid: {
    confusable: [
      "const p\u0430ge = 1;",
      "const \u03BFwner = 1;",
      "const \u0430\u03BF = 1;",
      "const \u0585 = 1;",
      "const n\u0585de = 1;",
    ].map((code) =>
      code.replaceAll(/\\u([\dA-F]{4})/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))),
    ),
  },
  valid: ["const page = 1;", "const \u05E9\u05DD = 1;", "class Page { #page = 1; }"],
});

forms("no-cwd-relative-read", {
  invalid: {
    cwdRelativeRead: [
      'import fs = require("node:fs"); fs.readFileSync("config.json");',
      'import { promises as fsp } from "node:fs"; await fsp.readFile("./config.json");',
      'import fs from "node:fs"; import path from "node:path"; fs.readFileSync(path.join("data", "config.json"));',
      'import fs from "node:fs"; const dir = "data/"; fs.readFileSync(dir + name);',
      'import fs from "node:fs"; fs.readFileSync(`data/${name}`);',
    ],
  },
  valid: [
    'import fs from "node:fs"; fs.readFileSync();',
    'import fs from "node:fs"; fs.readFileSync(new URL("./config.json", import.meta.url));',
    'import fs from "node:fs"; import path from "node:path"; fs.readFileSync(path.join(import.meta.dirname, "config.json"));',
    'import fs from "node:fs"; fs.readFileSync("/etc/hosts");',
    'import fs from "node:fs"; fs.readFileSync(`${dir}/config.json`);',
  ],
});

forms("zod-schema-name", {
  options: [{ prefix: "z" }],
  invalid: {
    invalidName: [
      'import { z } from "zod"; const user = z.object({ id: z.string() });',
      'import * as zod from "zod"; const user = zod.string().min(1).optional();',
    ],
  },
  valid: [
    'import { z } from "zod"; const zUser = z.object({ id: z.string() });',
    'import { z } from "zod"; const user = z.object({ id: z.string() }).parse(input);',
    'import { z } from "zod"; const { user } = z.object({}); const users = 4; const make = z; const row = load(); const next = load().next();',
    "const user = z.object({ id: z.string() });",
  ],
});

forms("create-route-property-order", {
  invalid: {
    outOfOrder: [
      'createFileRoute("/users")({ loader: load, beforeLoad: check });',
      "createRootRoute({ head, beforeLoad: check });",
      "createRootRouteWithContext<Context>()({ loader: load, component: Root, context });",
    ],
  },
  valid: [
    'createFileRoute("/users")({ loader: load, component: Users });',
    'createFileRoute("/users")({ ...shared, [key]: 1, custom: 2, loader: load, component: Users });',
    'createFileRoute("/users")(options);',
    "createRootRoute(options);",
    "createRootRoute();",
    "create({ loader: load, beforeLoad: check }); create()({ loader: load, beforeLoad: check });",
  ],
});

// The handler of a server function, wherever it is written, and each way to take the caller's input from its context.
forms("require-server-input-validation", {
  invalid: {
    missingValidator: [
      "const save = async ({ data }) => db.save(data); createServerFn().handler(save);",
      "async function save({ data }) { return data; } createServerFn().handler(save);",
      "createServerFn().handler(async ({ context, ...rest }) => db.save(rest));",
      "createServerFn().handler(async (ctx) => { const { data } = ctx; return db.save(data); });",
      'createServerFn().handler(async (ctx) => db.save(ctx["data"]));',
      "createServerFn().handler(async (ctx) => db.save(ctx?.data));",
    ],
    emptyValidator: [
      "const asOrder = (data: Order) => data; createServerFn().validator(asOrder).handler(({ data }) => db.save(data));",
    ],
    missingActionInput: [
      'import { defineAction } from "astro:actions"; async function save(input) { return input; } export const server = { save: defineAction({ handler: save }) };',
    ],
    typedInput: [
      '"use server"; async function save(id: string) { await db.save(id); } export default save;',
      '"use server"; const save = async (id: string) => db.save(id); export { save };',
      '"use server"; export default async function (id: string) { await db.save(id); }',
    ],
    missingConnectValidation: [
      'import connect = require("@connectrpc/connect-node"); connect.connectNodeAdapter({ routes });',
    ],
  },
  valid: [
    "createServerFn().handler(async ({ context }) => context.user);",
    "createServerFn().handler(async (ctx) => ctx.database.users());",
    "createServerFn().handler(async () => db.users());",
    'import { save } from "./save"; createServerFn().handler(save);',
    "createServerFn().handler();",
    "queue().handler(({ data }) => db.save(data));",
    '"use server"; import { save } from "./save"; export { save };',
  ],
});

forms("no-plain-http", {
  invalid: {
    plainHttp: [
      'fetch("http://api.example.com/users/" + id);',
      'fetch("http://api.example.com/users/" + id + "/orders");',
      'const host = "api.example.com"; fetch(`http://${host}/users/${id}`);',
      'const base = "http://api.example.com/v1/" + region; fetch(base + "/users");',
    ],
  },
  valid: [
    'fetch("https://api.example.com/users/" + id);',
    'fetch("http://localhost:3000/users/" + id);',
    // The host may go on in the next part: `.internal`.
    'fetch("http://billing" + suffix);',
    'const url = url + "/users"; fetch(url);',
    "fetch(url);",
  ],
});

forms("env-only-in-config", {
  invalid: {
    envAccess: [
      'import process = require("node:process"); connect(process.env.API_KEY);',
      "if (typeof process.env.API_KEY === 'string') start();",
      'process.env.API_KEY ??= "dev";',
    ],
  },
  valid: [
    "delete process.env.API_KEY;",
    'process.env.PORT = "3000";',
    'spawn("vite", [], { env: { ...process.env, PORT: "3000" } });',
    'spawn("vite", [], { env: { ...(process.env as Env), PORT: "3000" } });',
  ],
});

forms("env-only-in-config", { filename: "apps/web/vite.config.ts", valid: ["connect(process.env.API_KEY);"] });

forms("require-fetch-deadline", {
  invalid: {
    connectTransportNoDeadline: [
      'import connect = require("@connectrpc/connect-web"); connect.createConnectTransport({ baseUrl });',
    ],
    upstashNoDeadline: ['import { Redis } from "@upstash/redis"; const redis = Redis.fromEnv();'],
    missingSignal: ['fetch("https://api.example.com/" + id);', 'fetch("https://api.example.com", { signal: null });'],
  },
  valid: ["fetch();", "Clock.fromEnv();"],
});

forms("no-blocking-kdf", {
  invalid: {
    blockingKdf: ['import crypto = require("node:crypto"); export const hash = (p) => crypto.scryptSync(p, "s", 64);'],
  },
});

// `const { redirect } = require(…)` and `import x = require(…)` of the router, beside its `import`.
forms("safe-redirect", {
  invalid: {
    unsafeRedirect: [
      'import router = require("@tanstack/react-router"); export const go = (next: string) => { throw router.redirect({ href: next }); };',
      // An address that a function got later, from an answer of the same kind.
      "export async function go(req) { let next; next = req.query.next; res.redirect(next); }",
      'export const go = (req) => new Response(null, { status: 302, headers: [["Location", req.query.next]] });',
      "export const go = (req) => { location = req.query.next; };",
    ],
  },
  valid: [
    'export const go = (req) => new Response(null, { status: 302, headers: { ...cors, Vary: "Origin" } });',
    'export const go = () => new Response(null, { status: 302, headers: [...cors, ["Vary", "Origin"]] });',
    "export const go = (req) => { location.hash += req.query.next; };",
  ],
});

const spacing = getRule("require-readable-spacing");
const inFunction = (body: string): string => `function run() {\n${body}\n}\n`;
const BLOCK = "function load() {\n  return 1;\n}";

// Where the blank line goes: above the comment that belongs to the next block, and in the file's own line endings.
tester.run("require-readable-spacing (where the blank line goes)", spacing, {
  valid: [
    `"use client";\n${BLOCK}\n`,
    `const a = 1; ${BLOCK}\n`,
    `const a = 1; // the start\n\n${BLOCK}\n`,
    `const a = 1;\n\n/* Loads it. */\n${BLOCK}\n`,
    "namespace Api {\n  export const a = 1;\n  export const b = 2;\n}\n",
    inFunction("  const a = 1;\n  if (a) return;\n  look(a);"),
  ],
  invalid: [
    {
      code: `const a = 1;\n// Loads it.\n${BLOCK}\n`,
      output: `const a = 1;\n\n// Loads it.\n${BLOCK}\n`,
      errors: [{ messageId: "aroundBlock" }],
    },
    {
      code: `/* first */ const a = 1; // the start\n${BLOCK}\n// The end.\n`,
      output: `/* first */ const a = 1; // the start\n\n${BLOCK}\n// The end.\n`,
      errors: [{ messageId: "aroundBlock" }],
    },
    {
      code: `const a = 1;\r\n${BLOCK.replaceAll("\n", "\r\n")}\r\n`,
      output: `const a = 1;\r\n\r\n${BLOCK.replaceAll("\n", "\r\n")}\r\n`,
      errors: [{ messageId: "aroundBlock" }],
    },
    {
      code: `namespace Api {\n  export const a = 1;\n  export ${BLOCK}\n}\n`,
      output: `namespace Api {\n  export const a = 1;\n\n  export ${BLOCK}\n}\n`,
      errors: [{ messageId: "aroundBlock" }],
    },
  ],
});

tester.run("require-readable-spacing (declaration files)", spacing, {
  valid: [{ filename: "src/api.d.ts", code: 'import type { A } from "./a";\nexport declare const a: A;\n' }],
  invalid: [],
});

forms("no-real-time-wait-in-tests", {
  filename: "src/jobs.test.ts",
  invalid: {
    realTimeWait: [
      // The labelled loop that the `break` leaves is another one, so this one runs its whole time.
      "for (;;) { other: for (const a of list) { if (a.done) break other; } await new Promise((resolve) => setTimeout(resolve, 50)); }",
    ],
  },
  valid: [
    "poll: while (true) { const job = await load(); if (job.done) break poll; await new Promise((resolve) => setTimeout(resolve, 50)); }",
    "outer: poll: for (;;) { const job = await load(); if (job.done) break outer; await new Promise((resolve) => setTimeout(resolve, 50)); }",
  ],
});

forms("drizzle-sql-traps", {
  invalid: {
    spreadCondition: [
      'import { or } from "drizzle-orm"; db.select().from(t).where(or(...ids.map(toCondition)));',
      'import { or } from "drizzle-orm"; if (ready) db.select().from(t).where(or(...ids.map((id) => eq(t.id, id))));',
      'import { or } from "drizzle-orm"; if (ready && force) db.select().from(t).where(or(...ids.map((id) => eq(t.id, id))));',
      'import { or } from "drizzle-orm"; if (ids.length > limit) db.select().from(t).where(or(...ids.map((id) => eq(t.id, id))));',
    ],
  },
  valid: [
    'import { or } from "drizzle-orm"; if (ready && ids.length > 0) db.select().from(t).where(or(...ids.map((id) => eq(t.id, id))));',
    'import { or } from "drizzle-orm"; if (ids.length !== 0 && ready) db.select().from(t).where(or(...ids.map((id) => eq(t.id, id))));',
  ],
});

forms("no-unfailable-test", {
  filename: "src/port.test.ts",
  invalid: {
    constant: ['test("adds", () => { expect(-1).toBe(-1); });', 'test("adds", () => { expect(1).toBe(+1); });'],
    noAssertion: ['test("adds", () => {});'],
  },
  valid: ['test("adds", () => { expect(add(1, -2)).toBe(-1); });', 'test("adds", run);', 'test.todo("adds");'],
});

// `throw` in front of the call, or `throw: true` inside it, is the whole fix.
tester.run("throw-route-answers (code forms)", getRule("throw-route-answers"), {
  valid: [
    'const { redirect } = require("@tanstack/react-router"); function load() { throw redirect({ to: "/login" })!; }',
  ],
  invalid: [
    {
      code: 'const { notFound } = require("@tanstack/react-router"); function load() { notFound(); }',
      output: 'const { notFound } = require("@tanstack/react-router"); function load() { throw notFound(); }',
      errors: [{ messageId: "discarded" }],
    },
  ],
});

forms("throw-route-answers", {
  options: [{ requireThrow: true }],
  invalid: {
    mustThrow: [
      'import { redirect } from "@tanstack/react-router"; const load = () => redirect({ to: "/login" });',
      'import { redirect } from "@tanstack/react-router"; const answer = redirect({ to: "/login" });',
    ],
  },
});

const astro = (code: string): string => `import { defineAction } from "astro:actions"; ${code}`;
// A handler that comes from elsewhere can't be read here.
forms("require-server-input-validation", {
  invalid: {
    missingActionInput: [
      astro("const handler = async (input) => save(input); export const send = defineAction({ handler });"),
    ],
  },
  valid: [
    'export function make({ data, handler }) { seed(data); return createServerFn({ method: "POST" }).handler(handler); }',
    astro("export const authed = (handler) => defineAction({ handler });"),
    astro("let handler = async (input) => save(input); handler = checked; export const a = defineAction({ handler });"),
    astro("export function authed(accept, handler) { log(accept); return defineAction({ accept, handler }); }"),
    astro("export const send = defineAction({ handler: async (input, context) => load(context.locals.user) });"),
  ],
});

forms("use-tanstack-query-stable-client", {
  invalid: {
    unstableClient: [
      "const App = function app() { const client = new QueryClient(); return <Provider client={client} />; };",
      "export default memo(function App() { const client = new QueryClient(); return <Provider client={client} />; });",
    ],
  },
  valid: ["const client = function App() { return new QueryClient(); };"],
});

forms("no-style-assertions", {
  invalid: {
    styleAssertion: [
      'expect(css).toContain("user-select: none;");',
      'expect(css).toContain("-webkit-line-clamp: 2;");',
      'expect(css).toContain("-webkit-user-select: none;");',
      'expect(css).toContain("list-style: none;");',
      'expect(css).toContain("table-layout: fixed;");',
      'expect(css).toContain("mix-blend-mode: multiply;");',
      'expect(css).toContain("accent-color: red;");',
    ],
  },
  valid: [
    'expect(output).toContain("content: string; order: number; user: User;");',
    'expect(text).toContain("In this order: tea; coffee;");',
  ],
});

forms("design-system-footguns", {
  options: [
    {
      extraBannedClasses: {
        "!mt-4": { why: "is loud", instead: "mt-4" },
        "ml-1": { why: "is physical", instead: "ms-1" },
      },
    },
  ],
  invalid: { footgunClass: ['<p className="!mt-4 p-1" />', '<p className="md:!mt-4" />', '<p className="ml-1!" />'] },
  valid: ['<p className="mt-4" />'],
});

// Two steps, of which one recovers.
forms("effect-error-channel", {
  valid: [
    inGen(
      "yield* Effect.fail(new Stop()).pipe(Effect.annotateLogs({ step: 1 }), Effect.catchAll((cause) => report(cause)));",
    ),
  ],
});

forms("no-append-only-writes", {
  options: appendOnly,
  invalid: { immutableWrite: ["sql`DELETE FROM \\`ledger\\` WHERE id = ${id}`;"] },
});

forms("no-redacted-value", {
  valid: ['import { type value } from "effect/Redacted";\nexport type Reveal = typeof value;'],
});

forms("no-unconditional-self-recursion", {
  invalid: {
    unconditionalRecursion: ["async function poll() { later(async () => { await step(); }); return poll(); }"],
  },
});

forms("no-unfailable-test", {
  filename: "src/port.test.ts",
  invalid: {
    constant: [
      'test("is off", () => { expect(!1).toBe(false); });',
      'test("is a number", () => { expect(typeof 1).toBe("number"); });',
    ],
  },
});

forms("safe-telemetry-keys", {
  valid: ["cart.add(1, { email: to });", "sentCounter.create({ user_id: id });"],
});

forms("schema-table-exports", {
  filename: "src/db/schema.ts",
  invalid: {
    nonTableExport: [pgSchemaFile('const kit = toolkit("auth"); export const users = kit.table("users", {});')],
  },
});

forms("try-holds-only-io", {
  valid: [
    effectTry(
      "export const a = Effect.tryPromise({ try: () => load(), catch: (cause) => new Bad({ at: Schema.decodeUnknownSync(At)(cause) }) });",
    ),
  ],
});

// Helpers that do the I/O themselves. What is written in a call to one is still checked.
forms("try-holds-only-io", {
  options: [{ wrappers: ["dbQuery", "parsedRows"] }],
  invalid: {
    parsedInTry: [
      "Effect.tryPromise({ try: async () => zRow.parse(await dbQuery(q)), catch: toError });",
      "Effect.tryPromise({ try: () => dbQuery(async () => zRow.parse(await load())), catch: toError });",
      "Effect.tryPromise({ try: () => dbQuery(q).then((rows) => zRow.parse(rows)), catch: toError });",
      "Effect.tryPromise({ try: async () => zRow.parse(JSON.parse(await dbQuery(q))), catch: toError });",
      "Effect.tryPromise({ try: () => parsedRows.parse(zRow.parse(q)), catch: toError });",
      "Effect.tryPromise({ try: () => dbQueryRow.parse(row), catch: toError });",
    ],
    nestedRunInTry: ["Effect.tryPromise({ try: () => Effect.runPromise(dbQuery(q)), catch: toError });"],
  },
  valid: [
    "Effect.tryPromise({ try: () => dbQuery(() => tx.select()), catch: toError });",
    "Effect.tryPromise({ try: () => parsedRows.parse(q), catch: toError });",
    "Effect.tryPromise({ try: () => repo.parsedRows.decodeSync(q), catch: toError });",
  ],
});
forms("try-holds-only-io", {
  invalid: { parsedInTry: ["Effect.tryPromise({ try: () => parsedRows.parse(q), catch: toError });"] },
});
