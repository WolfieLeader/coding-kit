import { createTester, getRule, type Cases } from "./rule-tester.ts";

const tsx = createTester("tsx");
const ts = createTester("ts");

type Options = NonNullable<Cases["invalid"][number]["options"]>;

const reported = (messageId: string, codes: readonly string[], options?: Options) =>
  codes.map((code) => ({ code, errors: [{ messageId }], ...(options !== undefined && { options }) }));
const silent = (codes: readonly string[], options: Options) => codes.map((code) => ({ code, options }));

const meta = (content: string): string => `const tag = <meta name="viewport" content="${content}" />;`;

tsx.run("no-zoom-lock: values and generateViewport", getRule("no-zoom-lock"), {
  valid: [
    meta("width=device-width, maximum-scale=2"),
    meta("width=device-width, maximum-scale=10"),
    meta("width=device-width, maximum-scale=2.5, user-scalable=yes"),
    "export function generateViewport() { const cfg = { maximumScale: 2 }; return cfg; }",
    // Nothing of this one reaches the page.
    "function other() { const cfg = { userScalable: false }; return cfg; } export const viewport = { width: 1 };",
    "const map = { maximumScale: 1 }; export const view = map;",
  ],
  invalid: reported("zoomLock", [
    meta("width=device-width, user-scalable=false"),
    meta("width=device-width, maximum-scale=1.5"),
    meta("width=device-width, maximum-scale=1.99"),
    meta("width=device-width, maximum-scale=.5"),
    "export const viewport = { maximumScale: 1.5 };",
    'export const viewport = { userScalable: "false" };',
    "export function generateViewport() { const cfg = { userScalable: false }; return cfg; }",
    "export async function generateViewport() { const cfg = { maximumScale: 1 }; return { ...cfg }; }",
    "export const generateViewport = () => { const cfg = { maximumScale: 1 }; return cfg; };",
    "const shared = { userScalable: false }; export const viewport = shared;",
    "const shared = { userScalable: false }; export const viewport = { width: 1, ...shared };",
    "const shared = { userScalable: false }; export function generateViewport() { return shared; }",
  ]),
});

const image = (rest: string): string => `const view = <img src={src} alt="" ${rest} />;`;

tsx.run("require-image-dimensions: Tailwind classes are no stylesheet", getRule("require-image-dimensions"), {
  valid: [
    image('className="hero"'),
    image('className="logo logo--big"'),
    image('className="sr-only"'),
    image('className="size-10 relative"'),
    'import styles from "./card.module.css"; const view = <img src={src} alt="" className={styles.thumb} />;',
    'import styles from "./card.module.scss"; const view = <img src={src} alt="" className={cn(styles["thumb"], tone)} />;',
  ],
  invalid: reported("missingDimensions", [
    image('className="relative"'),
    image('className="cursor-pointer"'),
    image('className="select-none"'),
    image('className="overflow-hidden"'),
    image('className="ring-1"'),
    image('className="invert"'),
    image('className="dark:invert"'),
    image('className="pointer-events-none"'),
    image('className="animate-pulse"'),
    image('className="scale-105"'),
    image('className="[mask:none]"'),
    'import { styles } from "./card"; const view = <img src={src} alt="" className={styles.thumb} />;',
  ]),
});

tsx.run("require-image-dimensions: a height that is no height", getRule("require-image-dimensions"), {
  valid: [
    image('className="h-full w-full"'),
    'const view = <div className="h-10"><img src={src} alt="" className="h-full w-auto" /></div>;',
    'const view = <div className="h-10"><img src={src} alt="" className="max-h-full" /></div>;',
    'const view = <div className="h-10"><img src={src} alt="" className="h-full" /><button className="absolute inset-0" /></div>;',
    'const view = <Card>{match(sign).with(1, (sign) => <img src={sign.url} alt="" className="h-full" />)}</Card>;',
    'const view = <div className="aspect-video"><div className="h-full"><img src={src} alt="" className="h-full" /></div></div>;',
  ],
  invalid: reported("missingDimensions", [
    image('className="max-h-full"'),
    image('className="h-full"'),
    'const view = <div className="flex"><img src={src} alt="" className="h-full" /></div>;',
    'const view = <div className="aspect-video"><div className="flex"><img src={src} alt="" className="h-full" /></div></div>;',
    'const view = <div className="flex h-10"><img src={src} alt="" className="max-h-full" /><h1>{title}</h1></div>;',
    'const view = <div className="flex h-10">{rows.map((row) => <img src={row.url} alt="" className="h-full" />)}</div>;',
  ]),
});

tsx.run("require-image-dimensions: each branch on its own", getRule("require-image-dimensions"), {
  valid: [
    image('className={isBig ? "size-10" : "h-4 w-4"}'),
    image('className={cn("size-8", isRound && "rounded-full")}'),
    image('className={cn("w-8", isBig ? "h-10" : "h-4")}'),
    'const box = "size-8"; const view = <><img src={a} alt="" className={box} /><img src={b} alt="" className={box} /></>;',
    'const sizes = { sm: "size-4", lg: "size-8" }; const view = <img src={src} alt="" className={cn("rounded", sizes[size])} />;',
    image('className={cn("size-8", { a: a, b: b, c: c, d: d, e: e, f: f, g: g, h: h, i: i })}'),
  ],
  invalid: reported("missingDimensions", [
    image('className={isWide ? "w-4" : "h-4"}'),
    image('className={cn("rounded", isWide ? "w-4" : "h-4")}'),
    image('className={isBig ? "size-10" : "rounded"}'),
    'const sizes = { sm: "size-4", lg: "rounded" }; const view = <img src={src} alt="" className={sizes[size]} />;',
  ]),
});

tsx.run("require-image-dimensions: sizes in other places", getRule("require-image-dimensions"), {
  valid: [
    image("style={{ width: 32, height: 32 }}"),
    image('style={{ aspectRatio: "16 / 9" }}'),
    image("style={{ ...box }}"),
    image('width={32} className="h-8"'),
    "const box = { width: 32, height: 32 }; const view = <img src={src} alt='' style={box} />;",
    'const view = <img src="data:image/gif;base64,R0lGOD" alt="" />;',
    "const view = <img src={`data:image/png;base64,${text}`} alt='' />;",
    "const data = isReady ? `data:${type};base64,${text}` : ''; const view = <img src={data} alt='' />;",
    // A box that a stylesheet sizes.
    'const view = <span className="file-thumb">{url && <img src={url} alt="" />}</span>;',
    'import styles from "./a.module.css"; const view = <span className={styles.thumb}><img src={url} alt="" /></span>;',
    // Its height is fixed, and nothing stands beside it.
    'const view = <a href={link}><img src={src} alt="" className="h-8 w-auto" /></a>;',
    'const view = <a href={link}><img src={a} alt="" className="h-8 dark:hidden" /><img src={b} alt="" className="hidden h-8 dark:block" /></a>;',
    'const view = <div className="flex">{url ? <img src={url} alt="" className="h-8" /> : <img src={logo} alt="" className="h-8" />}</div>;',
    'const view = <div className="size-8 overflow-hidden"><a href={link}><img src={src} alt="" /></a></div>;',
  ],
  invalid: reported("missingDimensions", [
    image('style={{ width: "100%" }}'),
    image('style={{ width: 32, height: "auto" }}'),
    image("style={{ maxWidth: 32 }}"),
    image("style={isOn ? { width: 32, height: 32 } : undefined}"),
    'const view = <a href={link}><img src={src} alt="" className="h-8 w-auto" /> Home</a>;',
    'const view = <nav><img src={src} alt="" className="h-8 w-auto" /><h1>{title}</h1></nav>;',
    'const view = <nav>{url ? <img src={url} alt="" className="h-8" /> : null}<h1>{title}</h1></nav>;',
    "const data = isReady ? `data:${type};base64,${text}` : url; const view = <img src={data} alt='' />;",
    'const view = <div className="relative overflow-hidden"><img src={url} alt="" /></div>;',
  ]),
});

const footguns = getRule("design-system-footguns");
const box = (classes: string): string => `const view = <div className="${classes}" />;`;

tsx.run("design-system-footguns: one option for each kind", footguns, {
  valid: [
    ...silent([box("h-screen"), box("h-[100vh]")], [{ banViewportHeight: false }]),
    ...silent([box("transition-all hover:bg-muted")], [{ banWideTransition: false }]),
    ...silent([box("h-screen"), box("transition-all hover:bg-muted")], [{ banFootgunClasses: false }]),
  ],
  invalid: [
    ...reported("wideTransition", [box("transition-all hover:bg-muted")], [{ banViewportHeight: false }]),
    ...reported("footgunClass", [box("h-screen")], [{ banWideTransition: false }]),
    ...reported("footgunClass", [box("h-screen")], [{ banFootgunClasses: false, banViewportHeight: true }]),
  ],
});

tsx.run("design-system-footguns: 100vh in brackets, and in a const", footguns, {
  valid: [
    box("h-[100dvh]"),
    box("min-h-[100vh] overflow-x-hidden"),
    box("lg:h-[100vh]"),
    box("w-[100vh]"),
    'const cls = "h-screen"; const view = <aside className="hidden lg:block"><div className={cls} /></aside>;',
  ],
  invalid: reported("footgunClass", [
    box("h-[100vh]"),
    box("max-h-[100vh]"),
    box("grid min-h-[100vh] place-items-center"),
    'const cls = "h-screen"; const view = <div className={cls} />;',
    'const cls = "h-screen"; const view = <div className={cn("flex", cls)} />;',
  ]),
});

tsx.run("design-system-footguns: what a transition covers", footguns, {
  valid: [
    ...[
      "bg-no-repeat",
      "bg-fixed",
      "border-dotted",
      "border-double",
      "text-nowrap",
      "text-balance",
      "text-pretty",
      "text-start",
      "text-end",
      "text-ellipsis",
      "text-shadow-md",
      "border-spacing-2",
      "bg-top",
      "bg-blend-multiply",
      "outline-none",
      "outline-2",
      "outline-dashed",
      "outline-offset-2",
    ].map((change) => box(`transition-all hover:${change}`)),
    'const view = <div className={cn("transition-all hover:bg-muted", isOpen ? "p-4" : "hover:p-2")} />;',
    'const view = <div className={cn("transition-all hover:bg-muted", "hover:scale-105")} />;',
  ],
  invalid: reported("wideTransition", [
    box("transition-all hover:outline-primary"),
    box("transition-all hover:outline-red-500 hover:bg-muted"),
    box("transition-all hover:border-t-red-500"),
    'const view = <div className={cn("transition-all hover:bg-muted", "p-4")} />;',
    'const view = <div className={cn("transition-all", "hover:bg-muted", className)} />;',
  ]),
});

tsx.run("design-system-footguns: a class that Tailwind never sees", footguns, {
  valid: [
    "const view = <div className={`w-[347px] ${extra}`} />;",
    "const view = <div className={`${extra} w-4`} />;",
    `const view = <div className="before:content-['…']" />;`,
    "const view = <div title={`w-[${width}px]`} />;",
    ...silent(["const view = <div className={`w-[${width}px]`} />;"], [{ banDynamicClasses: false }]),
  ],
  invalid: reported("dynamicClass", [
    "const view = <div className={`min-h-[${height}px]`} />;",
    "const view = <div className={`flex md:w-[calc(100%-${gap}px)]`} />;",
    "const view = <div className={`w-[var(--${name})]`} />;",
    "const view = <div className={`data-[state=${state}]:bg-muted`} />;",
    "const view = <div className={cn('flex', `bg-[${color}]`)} />;",
    "const cls = `h-[${height}px]`; const view = <div className={cls} />;",
  ]),
});

const button = (classes: string): string => `const view = <button type="button" className="${classes}">Go</button>;`;

tsx.run("design-system-footguns: a focus ring that goes away", footguns, {
  valid: [
    button("outline-none focus-visible:ring-2"),
    button("focus:outline-none focus:border-primary"),
    button("outline-none focus-visible:outline-2"),
    button("outline-none focus:shadow-md"),
    button("outline-none focus-visible:bg-accent"),
    button("outline-none data-[highlighted]:bg-accent"),
    button("outline-none data-focus-visible:ring-2"),
    // The browser hides it for a mouse in the same way.
    button("focus:not-focus-visible:outline-none"),
    button("[&:focus:not(:focus-visible)]:outline-none"),
    button("hover:outline-none"),
    'const view = <button className={cn("outline-none", ring)}>Go</button>; const ring = "focus-visible:ring-2";',
    'const view = <button className={cn(buttonVariants(), "outline-none")}>Go</button>;',
    // The caret shows where the focus is.
    'const view = <input className="outline-none" />;',
    'const view = <input type="email" className="outline-none" />;',
    'const view = <textarea className="outline-none" />;',
    'const view = <div role="textbox" tabIndex={0} contentEditable className="outline-none" />;',
    'const view = <button className={cn("outline-none", index === selectedIndex ? "bg-accent" : "p-1")}>Go</button>;',
    // Focus gets here by a script alone.
    'const view = <button tabIndex={-1} className="outline-none">Go</button>;',
    'const view = <div tabIndex={-1} className="outline-none" />;',
    'const view = <div className="outline-none" />;',
    'const view = <div className="focus-within:ring-2"><button className="outline-none">Go</button></div>;',
    // What the component draws on its own is in another file.
    'const view = <Button className="outline-none">Go</Button>;',
    ...silent([button("outline-none")], [{ banFocusRingRemoval: false }]),
  ],
  invalid: reported("focusRing", [
    button("outline-none"),
    button("outline-0"),
    button("outline-hidden"),
    button("rounded focus:outline-none"),
    button("focus-visible:outline-none hover:bg-muted"),
    button("outline-none focus:outline-0"),
    button("outline-none focus:ring-0 focus:border-none"),
    'const view = <a href={link} className="outline-none">Go</a>;',
    'const view = <select className="outline-none" />;',
    'const view = <input type="checkbox" className="outline-none" />;',
    'const view = <div role="button" tabIndex={0} className="outline-none" />;',
    'const view = <button className={cn("outline-none", className)}>Go</button>;',
    'const base = "outline-none"; const view = <button className={base}>Go</button>;',
  ]),
});

tsx.run("design-system-footguns: more sides", footguns, {
  valid: silent(
    [box("float-start clear-end scroll-ms-2"), box("right-1/2 translate-x-1/2"), box("float-none clear-both")],
    [{ enforceLogical: true }],
  ),
  invalid: [
    ...[
      ["float-left", "float-start"],
      ["float-right", "float-end"],
      ["clear-left", "clear-start"],
      ["clear-right", "clear-end"],
      ["scroll-ml-2", "scroll-ms-2"],
      ["-scroll-mr-2", "-scroll-me-2"],
      ["md:scroll-pl-4", "md:scroll-ps-4"],
      ["scroll-pr-4", "scroll-pe-4"],
      ["right-1/2", "end-1/2"],
    ].map(([cls = "", instead]) => ({
      code: box(cls),
      options: [{ enforceLogical: true }],
      errors: [{ messageId: "physicalClass", data: { cls, instead } }],
    })),
  ],
});

tsx.run("no-arbitrary-values: values with no scale", getRule("no-arbitrary-values"), {
  valid: [
    box("[scrollbar-width:none]"),
    box("transition-[width,height]"),
    box("grid-cols-[auto_1fr]"),
    box("grid-cols-[minmax(0,1fr)_auto]"),
    box("grid-cols-[minmax(0px,1fr)_auto]"),
    box("w-[calc(100%-var(--gap))]"),
    box("bg-[--alpha(var(--color-primary)/50%)]"),
    // It never reaches the stylesheet, which `design-system-footguns` reports.
    "const view = <div className={`min-h-[${height}px]`} />;",
  ],
  invalid: [
    ...reported("arbitraryValue", [
      box("w-[calc(100%-13px)]"),
      box("grid-cols-[minmax(13px,1fr)_auto]"),
      box("w-[110%]"),
      box("bg-[#fff]"),
      "const view = <div className={`h-[13px] min-h-[${height}px]`} />;",
    ]),
    ...reported(
      "arbitraryValue",
      [box("transition-[width,height]"), box("grid-cols-[auto_1fr]")],
      [{ allowKeywordProperties: false }],
    ),
  ],
});

const colors = getRule("no-raw-colors");
tsx.run("no-raw-colors: Tailwind 4 and every colour function", colors, {
  valid: [
    box("inset-ring-border text-shadow-md inset-shadow-sm drop-shadow-lg"),
    box("bg-[color-mix(in_oklab,var(--primary)_10%,transparent)]"),
    box("bg-[light-dark(var(--paper),var(--ink))]"),
    box("bg-[rgb(from_var(--primary)_r_g_b/50%)]"),
    box("bg-[inherit] text-[transparent] text-[currentColor]"),
    box("text-[length:var(--size)] bg-[url(/red.png)]"),
    'const cls = "bg-muted"; const view = <div className={cls} />;',
    ...silent([box("bg-[color-mix(in_srgb,var(--primary),black)]"), box("bg-[white]")], [{ allowWhiteBlack: true }]),
  ],
  invalid: reported("rawColor", [
    box("inset-ring-red-500"),
    box("inset-shadow-red-500/50"),
    box("text-shadow-sky-300"),
    box("drop-shadow-red-500"),
    box("scrollbar-thumb-zinc-400"),
    box("bg-mauve-500"),
    box("bg-red-500/(--fade)"),
    box("bg-[color-mix(in_oklab,#ff0000_10%,transparent)]"),
    box("bg-[color-mix(in_oklab,var(--primary),red)]"),
    box("bg-[color-mix(in_srgb,var(--primary),black)]"),
    box("bg-[hwb(194_0%_0%)]"),
    box("bg-[light-dark(rgb(0,0,0),rgb(255,255,255))]"),
    box("bg-[light-dark(#fff,var(--ink))]"),
    box("bg-[red]"),
    box("text-[color:rebeccapurple]"),
    box("bg-[rgb(calc(1*255),0,0)]"),
    'const cls = "bg-red-500"; const view = <div className={cls} />;',
    'const tones = { bad: "bg-red-500" }; const view = <div className={cn("p-2", tones[tone])} />;',
  ]),
});

const allowRed = [
  { allow: [{ file: "src/brand.tsx", value: "bg-red-500", reason: "The brand page shows the palette itself." }] },
];
tsx.run("no-raw-colors: one file's exception", colors, {
  valid: [{ code: box("bg-red-500"), filename: `${process.cwd()}/src/brand.tsx`, options: allowRed }],
  invalid: [
    { code: box("bg-red-600"), filename: `${process.cwd()}/src/brand.tsx`, options: allowRed, errors: 1 },
    { code: box("bg-red-500"), filename: `${process.cwd()}/src/other.tsx`, options: allowRed, errors: 1 },
  ],
});

tsx.run("no-static-element-id: loops and callbacks in callbacks", getRule("no-static-element-id"), {
  valid: [
    'const view = <li id="row" />;',
    // The loop ends with it.
    'function find() { for (const row of rows) { if (row.isOpen) return <p id="open" />; } return null; }',
    'function last() { let el; for (const row of rows) el = <p id="last" />; return el; }',
    // Each component draws its own part, and only one of them may be on the page.
    'const pages = names.map((name) => { function Page() { return <main id="main" />; } return Page; });',
    'const view = rows.map((row) => <button key={row.id} onClick={() => open(<p id="menu" />)} />);',
  ],
  invalid: reported("staticId", [
    'const items = []; for (const row of rows) items.push(<li id="row" />);',
    'const items = []; for (const row in rows) items.push(<li key={row}><b id="row" /></li>);',
    'const items = []; for (let at = 0; at < 3; at++) { items.push(<li id="row" />); }',
    'const items = []; while (rows.length > 0) items.push(<li id="row" />);',
    'const items = []; for (const row of rows) { const item = <li id="row" />; items.push(item); }',
    'const view = rows.map((row) => { const cell = () => <td id="cell" />; return <tr>{cell()}</tr>; });',
    'const view = rows.map((row) => <Cell render={() => <td id="cell" />} />);',
    'const view = Array.from(rows, (row) => <li id="row" />);',
  ]),
});

const styled = (setup: string): string => `const vars = { "--gap": gap }; ${setup} const view = <p style={vars} />;`;
tsx.run("no-inline-styles: a read is no write", getRule("no-inline-styles"), {
  valid: [
    styled("Object.keys(vars);"),
    styled("console.log(vars);"),
    styled("const text = JSON.stringify(vars);"),
    styled("const gapNow = vars.width;"),
    styled("const both = Object.assign({}, vars);"),
    styled('vars["--gap"] = 2;'),
    styled("const has = vars[name] === undefined;"),
  ],
  invalid: reported("dynamicStyle", [
    styled("vars.width = 1;"),
    styled("vars[name] = 1;"),
    styled("vars.width ??= 1;"),
    styled("vars.width++;"),
    styled("({ width: vars.width } = size);"),
    styled("[vars.width] = sizes;"),
    styled("Object.assign(vars, position);"),
    styled('Object.defineProperty(vars, "width", { value: 1 });'),
    styled('Reflect.set(vars, "width", 1);'),
    styled("const same = vars; same.width = 1;"),
  ]),
});

ts.run("no-inline-styles: no JSX, no work", getRule("no-inline-styles"), { valid: ["const a = 1;"], invalid: [] });
