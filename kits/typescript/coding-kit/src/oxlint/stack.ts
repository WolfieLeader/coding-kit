import type { DecisionLayerName } from "./types.ts";

export const RUNTIMES = [
  "node",
  "bun",
  "bun-compile",
  "cloudflare-workers",
  "browser",
  "react-native",
  "universal",
] as const;
export const STYLES = ["plain", "effect"] as const;
export const FRONTENDS = ["react", "effect-ui", "vue", "svelte"] as const;
export const FRAMEWORKS = ["tanstack-start", "nextjs", "astro", "nuxt", "sveltekit", "expo"] as const;
export const SERVERS = ["hono", "effect-server"] as const;
export const SCHEMAS = ["zod", "effect-schema", "valibot", "arktype", "typebox", "none"] as const;
export const KINDS = ["service", "library", "cli"] as const;
export const NATIVE_MODULES = ["expo", "nitro", "turbo"] as const;

export type CodingKitRuntime = (typeof RUNTIMES)[number];
export type CodingKitStyle = (typeof STYLES)[number];
export type CodingKitFrontend = (typeof FRONTENDS)[number];
export type CodingKitFramework = (typeof FRAMEWORKS)[number];
export type CodingKitServer = (typeof SERVERS)[number];
export type CodingKitSchema = (typeof SCHEMAS)[number];
export type CodingKitKind = (typeof KINDS)[number];
export type CodingKitNativeModules = (typeof NATIVE_MODULES)[number];

/** What one piece of code is: where it runs and which library does each job. */
export interface CodingKitStack {
  /**
   * Where this code runs. Required everywhere and never inherited: a package states its own.
   * `universal` is code that uses only standard JavaScript (no Node, Bun, browser or Workers APIs).
   * An Expo app adds `"browser"` when it also ships to the web, and a server runtime for its API routes.
   */
  readonly runtime: readonly CodingKitRuntime[];
  /**
   * How the code is written. `"effect"` (Effect 4) is the kit's recommended style.
   * A package inherits the root's style; `server: "effect-server"`, `frontend: "effect-ui"` and
   * `schema: "effect-schema"` set `"effect"` for their package.
   */
  readonly style?: CodingKitStyle;
  /** What renders the UI. Turns on the web-app rules unless `kind` is `"library"`. */
  readonly frontend?: CodingKitFrontend;
  /**
   * A full-stack framework. `"tanstack-start"` and `"nextjs"` set `frontend: "react"`, `"nuxt"` sets `"vue"` and
   * `"sveltekit"` sets `"svelte"`. `"astro"` runs on `"node"` or `"cloudflare-workers"`, takes `frontend` only for
   * islands, and validates with zod from `astro/zod`. `"expo"` runs on `"react-native"` and sets `frontend: "react"`.
   */
  readonly framework?: CodingKitFramework;
  /** What serves HTTP. Makes the package a service. `"effect-server"` needs Effect Schema. */
  readonly server?: CodingKitServer;
  /**
   * What validates data at boundaries. Inherited from the root; otherwise `"effect-schema"` under the
   * Effect style and `"zod"` under the plain style. `"none"` validates by hand in `paths.schemaBoundary` files.
   */
  readonly schema?: CodingKitSchema;
  /** Only when no other key says it: a library, a command-line tool, or a service with no HTTP server. */
  readonly kind?: CodingKitKind;
  /**
   * How this package writes its own native modules, on runtime `"react-native"`: the Expo Modules API, Nitro Modules or
   * React Native's Turbo Modules. Refuses the other two and the legacy bridge. A package that only installs native
   * libraries leaves it out.
   */
  readonly nativeModules?: CodingKitNativeModules;
}

/** The choices that select import bans. */
export interface StackChoices {
  readonly style: CodingKitStyle;
  readonly schema: CodingKitSchema;
  readonly server: CodingKitServer | undefined;
  readonly nativeModules: CodingKitNativeModules | undefined;
}

export interface ResolvedStack extends StackChoices {
  /** Always starts with `base`. */
  readonly layers: readonly DecisionLayerName[];
}

export interface InheritedStack {
  readonly style?: CodingKitStyle | undefined;
  readonly schema?: CodingKitSchema | undefined;
}

const SERVER_RUNTIMES: ReadonlySet<CodingKitRuntime> = new Set(["node", "bun", "bun-compile", "cloudflare-workers"]);
const ASTRO_RUNTIMES: ReadonlySet<CodingKitRuntime> = new Set(["node", "cloudflare-workers", "browser"]);

/** What a framework renders, so it sets `frontend`. Astro renders any of them. */
const RENDERS: Readonly<Partial<Record<CodingKitFramework, { frontend: CodingKitFrontend; name: string }>>> = {
  "tanstack-start": { frontend: "react", name: "React" },
  nextjs: { frontend: "react", name: "React" },
  expo: { frontend: "react", name: "React" },
  nuxt: { frontend: "vue", name: "Vue" },
  sveltekit: { frontend: "svelte", name: "Svelte" },
};

const RENAMED_RUNTIMES: Readonly<Record<string, CodingKitRuntime>> = {
  workers: "cloudflare-workers",
  bunCompile: "bun-compile",
};

function checkValue(where: string, key: string, value: unknown, allowed: readonly string[]): void {
  if (value === undefined || (typeof value === "string" && allowed.includes(value))) return;
  const renamed = typeof value === "string" ? RENAMED_RUNTIMES[value] : undefined;
  const hint = key === "runtime" && renamed !== undefined ? ` It is now "${renamed}".` : "";
  throw new Error(
    `coding-kit: ${where}: ${key} ${JSON.stringify(value)} is not one of ${allowed.map((v) => `"${v}"`).join(", ")}.${hint}`,
  );
}

type Problem = (message: string) => Error;

/** Values outside the unions, and keys that contradict each other within one object. */
function checkKeys(stack: CodingKitStack, where: string, problem: Problem): void {
  const runtimeList: unknown = stack.runtime;
  if (!Array.isArray(runtimeList) || runtimeList.length === 0) {
    throw problem('set runtime to where this code runs, for example runtime: ["node"].');
  }
  for (const runtime of stack.runtime) checkValue(where, "runtime", runtime, RUNTIMES);
  checkValue(where, "style", stack.style, STYLES);
  checkValue(where, "frontend", stack.frontend, FRONTENDS);
  checkValue(where, "framework", stack.framework, FRAMEWORKS);
  checkValue(where, "server", stack.server, SERVERS);
  checkValue(where, "schema", stack.schema, SCHEMAS);
  checkValue(where, "kind", stack.kind, KINDS);
  checkValue(where, "nativeModules", stack.nativeModules, NATIVE_MODULES);

  if (stack.runtime.includes("universal") && stack.runtime.length > 1) {
    throw problem('runtime "universal" means standard JavaScript only, so it cannot be listed with other runtimes.');
  }
  const renders = stack.framework === undefined ? undefined : RENDERS[stack.framework];
  if (renders !== undefined && stack.frontend !== undefined && stack.frontend !== renders.frontend) {
    throw problem(
      `framework "${String(stack.framework)}" renders ${renders.name}, so it cannot take frontend "${stack.frontend}".`,
    );
  }
  if (stack.framework === "astro") checkAstro(stack, problem);
  checkReactNative(stack, problem);
  if (stack.server === undefined) return;
  if (stack.kind === "library" || stack.kind === "cli") {
    throw problem(`server "${stack.server}" makes this a service, so it cannot also be kind "${stack.kind}".`);
  }
  if (!stack.runtime.some((runtime) => SERVER_RUNTIMES.has(runtime))) {
    throw problem(
      `server "${stack.server}" needs a server runtime: "node", "bun", "bun-compile" or "cloudflare-workers".`,
    );
  }
}

/** Astro 7 has official adapters for Node and Cloudflare, no Effect UI integration, and its own request pipeline. */
function checkAstro(stack: CodingKitStack, problem: Problem): void {
  if (stack.frontend === "effect-ui") {
    throw problem('framework "astro" has no Effect UI integration, so it cannot take frontend "effect-ui".');
  }
  if (stack.server === "effect-server") {
    throw problem(
      'framework "astro" serves requests through its own pipeline (Hono only through `astro/hono`), so it cannot take server "effect-server".',
    );
  }
  const other = stack.runtime.find((runtime) => !ASTRO_RUNTIMES.has(runtime));
  if (other !== undefined || !stack.runtime.some((runtime) => runtime !== "browser")) {
    const why = other === "bun" || other === "bun-compile" ? ` Astro 7 has no official adapter for "${other}".` : "";
    throw problem(
      `framework "astro" renders on the server or at build time, so runtime needs "node" or "cloudflare-workers", plus "browser" for islands.${why}`,
    );
  }
}

/** Expo is the one framework here that runs on phones, and only code there has native modules. */
function checkReactNative(stack: CodingKitStack, problem: Problem): void {
  if (stack.runtime.includes("react-native")) {
    if (stack.framework !== undefined && stack.framework !== "expo") {
      throw problem(
        `framework "${stack.framework}" renders web pages, so it cannot run on "react-native". Give the mobile app a package of its own.`,
      );
    }
    return;
  }
  if (stack.framework === "expo") {
    throw problem(
      'framework "expo" builds mobile apps, so it needs runtime "react-native", plus "browser" for the web.',
    );
  }
  if (stack.nativeModules !== undefined) {
    throw problem(`nativeModules "${stack.nativeModules}" is code for phones, so it needs runtime "react-native".`);
  }
}

/** Style and schema: own keys, then what own keys imply, then inherited values, then the style's default schema. */
function resolveChoices(
  stack: CodingKitStack,
  inherited: InheritedStack,
  problem: Problem,
): Pick<StackChoices, "style" | "schema"> {
  const effectPart =
    stack.server === "effect-server"
      ? 'server "effect-server"'
      : stack.frontend === "effect-ui"
        ? 'frontend "effect-ui"'
        : undefined;
  const style =
    stack.style ?? (effectPart !== undefined || stack.schema === "effect-schema" ? "effect" : inherited.style);
  if (style === undefined) {
    throw problem('set style to "plain" or "effect" ("effect" is the kit\'s recommended style).');
  }
  // The root's schema goes with the root's style: a package that picks its own style gets that style's default.
  const inheritsSchema = effectPart === undefined && (stack.style === undefined || stack.style === inherited.style);
  // Astro's Actions and content collections take zod 4 schemas only, so an Astro package always picks zod.
  const astro = stack.framework === "astro";
  const schema =
    stack.schema ??
    (astro ? "zod" : undefined) ??
    (inheritsSchema ? inherited.schema : undefined) ??
    (style === "effect" ? "effect-schema" : "zod");
  if (astro && schema !== "zod") {
    throw problem(
      `framework "astro" validates Actions and content collections with zod 4 only, so it needs schema "zod" (imported from \`astro/zod\`).`,
    );
  }

  const fromRoot = stack.schema === undefined ? `, and schema "${schema}" comes from the root config` : "";
  if (effectPart !== undefined && style !== "effect") {
    throw problem(`${effectPart} is Effect code, so it needs style "effect".`);
  }
  if (effectPart !== undefined && schema !== "effect-schema") {
    throw problem(`${effectPart} takes Effect Schema fields, so it needs schema "effect-schema"${fromRoot}.`);
  }
  if (schema === "effect-schema" && style !== "effect") {
    throw problem(`schema "effect-schema" is part of Effect, so it needs style "effect"${fromRoot}.`);
  }
  return { style, schema };
}

function stackLayers(stack: CodingKitStack, style: CodingKitStyle): DecisionLayerName[] {
  const frontend = stack.frontend ?? (stack.framework === undefined ? undefined : RENDERS[stack.framework]?.frontend);
  const layers = new Set<DecisionLayerName>(["base"]);
  for (const runtime of stack.runtime) {
    if (runtime === "universal") continue;
    if (runtime === "bun-compile") layers.add("bun");
    layers.add(runtime);
  }
  if (style === "effect") layers.add("effect");
  if (frontend !== undefined) layers.add(frontend);
  if (stack.framework !== undefined) layers.add(stack.framework);
  if (stack.kind !== undefined) layers.add(stack.kind);
  if (stack.server !== undefined) layers.add("service");
  // React on a phone ships no page: no DOM, no HTML, and Metro keeps the bundle on the device.
  const isWeb = !stack.runtime.includes("react-native") || stack.runtime.includes("browser");
  if (frontend !== undefined && isWeb && stack.kind !== "library") layers.add("web-app");
  return [...layers];
}

/**
 * Turns the keys of the root config or of one package into the kit's layers and choices.
 * Contradictions throw, naming `where`. A package's own keys, and what they imply, win over inherited values.
 */
export function resolveStack(stack: CodingKitStack, inherited: InheritedStack, where: string): ResolvedStack {
  const problem: Problem = (message) => new Error(`coding-kit: ${where}: ${message}`);
  checkKeys(stack, where, problem);
  const { style, schema } = resolveChoices(stack, inherited, problem);
  return {
    layers: stackLayers(stack, style),
    style,
    schema,
    server: stack.server,
    nativeModules: stack.nativeModules,
  };
}

const LEGACY_RUNTIMES: Readonly<Record<string, CodingKitRuntime>> = {
  node: "node",
  bun: "bun",
  bunCompile: "bun-compile",
  "bun-compile": "bun-compile",
  workers: "cloudflare-workers",
  browser: "browser",
};

/** The 0.3 keys for a 0.2 `layers` list, written as source so the error can show them. */
function migrateLayers(layers: readonly unknown[]): string {
  const names = new Set(layers.filter((layer) => typeof layer === "string"));
  const has = (...options: string[]): boolean => options.some((name) => names.has(name));
  const isStart = has("tanstackStart", "tanstack-start");
  const isWeb = isStart || has("react", "webApp", "web-app");
  const parts: string[] = [];
  const runtime = [...new Set([...names].flatMap((name) => LEGACY_RUNTIMES[name] ?? []))];
  parts.push(`runtime: ${JSON.stringify(runtime.length > 0 ? runtime : [isWeb ? "browser" : "node"])}`);
  // 0.2 paired the effect layer with zod, so the migration keeps zod.
  parts.push(has("effect") ? 'style: "effect", schema: "zod"' : 'style: "plain"');
  if (isStart) parts.push('framework: "tanstack-start"');
  else if (isWeb) parts.push('frontend: "react"');
  const kind = has("library") ? "library" : has("cli") ? "cli" : undefined;
  if (kind !== undefined) parts.push(`kind: "${kind}"`);
  else if (has("service") && runtime.some((name) => SERVER_RUNTIMES.has(name))) {
    parts.push('server: "hono"');
  } else if (has("service")) parts.push('kind: "service"');
  return `{ ${parts.join(", ")} }`;
}

/** 0.3 replaced `layers` and `scopes`; say exactly what to write instead. */
export function assertNoLegacyKeys(options: object): void {
  const legacy = options as { readonly layers?: unknown; readonly scopes?: unknown };
  const notes: string[] = [];
  if (Array.isArray(legacy.layers)) {
    notes.push(
      `\`layers\` became named keys. Write ${migrateLayers(legacy.layers)}. Move a custom layer's plugins, rules and overrides to the top-level keys of the same name.`,
    );
  }
  if (legacy.scopes !== undefined) {
    notes.push(
      '`scopes` became `packages`, keyed by folder: packages: { "apps/api": { runtime: ["node"], server: "hono" } }.',
    );
  }
  if (notes.length > 0) {
    throw new Error(`coding-kit 0.3: ${notes.join(" ")} See the 0.3.0 entry in coding-kit's CHANGELOG.md.`);
  }
}

const UNSAFE_FOLDER = /(?:^|\/)\.\.?(?:\/|$)|[*?{}[\]!\\]|^[A-Za-z]:/;

/** A `packages` key as a plain relative folder, or an error naming it. */
export function packageFolder(key: string): string {
  const folder = key.replace(/^\.\//, "").replace(/(?<!\/)\/+$/, "");
  if (folder === "" || folder.startsWith("/") || UNSAFE_FOLDER.test(folder)) {
    throw new Error(
      `coding-kit: packages[${JSON.stringify(key)}]: a package key is a folder relative to this config, such as "apps/api", with no "..", glob characters or absolute path.`,
    );
  }
  return folder;
}
