import {
  closest,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  isGlobalOrBareIdentifier,
  isPartName,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

// The prefixes bundlers inline into browser code: Next.js `NEXT_PUBLIC_`, Vite `VITE_`, Astro and SvelteKit `PUBLIC_`,
// Expo `EXPO_PUBLIC_`, Create React App `REACT_APP_` and Gatsby `GATSBY_`. Nuxt puts `NUXT_PUBLIC_` into each page.
const PUBLIC_PREFIX = /^(?:NEXT_PUBLIC|NUXT_PUBLIC|VITE|PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY)_/;
const SECRET_WORD = /SECRET|PASSWORD|PRIVATE_KEY|SERVICE_ROLE/;
/** `RESET_PASSWORD_URL`, `PASSWORD_MIN_LENGTH` and `ENABLE_PASSWORD_LOGIN` say something about one, and hold none. */
const HOLDS_NONE = /_(?:LENGTH|LOGIN|URL)$/;
/** `SECRET_WEBHOOK_URL` is itself the secret, and `DB_PASSWORD_URL` has the password in it. */
const HOLDS_ONE = /SECRET|PRIVATE_KEY|SERVICE_ROLE|(?:^|_)(?:DB|DATABASE)_/;

/** A token, a key or an address with a password in it, by the end of its name: `AUTH_TOKEN_TTL` is none. */
const SECRET_END =
  /(?:ACCESS|AUTH|BEARER|REFRESH|SESSION)_TOKEN$|(?:ENCRYPTION|SIGNING)_KEY$|(?:DATABASE|POSTGRES|REDIS)_URL$/;
/** Their makers say to put these in a page: a public token of Mapbox, Cesium or Shopify's storefront, and Firebase's address. */
const FOR_PAGES = /CESIUM|FIREBASE|MAPBOX|STOREFRONT/;

function holdsSecret(name: string): boolean {
  if (SECRET_END.test(name) && !FOR_PAGES.test(name)) return true;
  return SECRET_WORD.test(name) && (HOLDS_ONE.test(name) || !HOLDS_NONE.test(name));
}

/** The name when it is a secret under a public prefix. */
function publicSecretName(name = ""): string | undefined {
  return PUBLIC_PREFIX.test(name) && holdsSecret(name) ? name : undefined;
}

const VITE_PACKAGES = new Set(["vite", "vite-plus", "vitest/config"]);
const VITE_FILE = /(?:^|[\\/])vite(?:st)?\.config\.[cm]?[jt]s$/;
const NEXT_FILE = /(?:^|[\\/])next\.config\.m?[jt]s$/;
/** Expo ships this config in the app: `extra` comes back from `Constants.expoConfig`. */
const EXPO_FILE = /(?:^|[\\/])app\.config\.[cm]?[jt]s$/;

/** SvelteKit's modules of public variables. */
const KIT_PUBLIC_MODULES = new Set(["$app/env/public", "$env/dynamic/public", "$env/static/public"]);

const NUXT_FILE = /(?:^|[\\/])nuxt\.config\.[cm]?[jt]s$/;
/** Where a new word starts: `apiKey` and `api.key`. */
const CAMEL_HUMP = /(?<=[a-z\d])(?=[A-Z])|\./g;

/** `process.env` or `import.meta.env`. */
function isEnvObject(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "MemberExpression" || getMemberPropertyName(target) !== "env") return false;
  const host = unwrapExpression(target.object);
  if (isGlobalOrBareIdentifier(host, "process")) return true;
  return (
    host?.type === "MetaProperty" &&
    getIdentifierName(host.meta) === "import" &&
    getIdentifierName(host.property) === "meta"
  );
}

/**
 * Whether this is Vite's `loadEnv(mode, folder, prefixes)`, and gives a variable: one that starts with a prefix, `VITE_`
 * when none is given. All of them start with `""`, which is what an empty `name` asks for.
 */
function loads(node: AstNode | undefined, name: string, context: RuleContext): boolean {
  if (node?.type !== "CallExpression" || nameOf(node.callee) !== "loadEnv") return false;
  const given = node.arguments?.[2];
  const list = resolveConstExpr(given, context);
  const prefixes = (list?.type === "ArrayExpression" ? (list.elements ?? []) : [given]).map((prefix) =>
    prefix === undefined ? "VITE_" : resolveStaticString(prefix, context),
  );
  // Another file has the prefix, and the code reads a secret by its name.
  return prefixes.some((prefix) => (prefix === undefined ? name !== "" : name.startsWith(prefix)));
}

/** Whether `name` of this object is a variable of the environment, also in `{ ...process.env, ...loadEnv(mode, ".", "") }`. */
function givesEnv(owner: AstNode | null | undefined, name: string, context: RuleContext, depth = 0): boolean {
  const source = resolveConstExpr(owner, context);
  if (isEnvObject(source) || loads(source, name, context)) return true;
  // `const env = { ...env }` leads back to itself.
  if (source?.type !== "ObjectExpression" || depth > 4) return false;
  // The last one that has it counts.
  for (const { type, argument, key, computed } of (source.properties ?? []).toReversed()) {
    if (type !== "SpreadElement" && getPropertyName(key, computed) === name) return false;
    if (type === "SpreadElement" && givesEnv(argument, name, context, depth + 1)) return true;
  }
  return false;
}

/** `Object.keys(env)` gives the names, and `Object.entries(env).filter(…)` a part that nobody sees here. */
const TAKES_PART = new Set(["filter", "keys", "omit", "pick"]);

function takesPart(call: AstNode, context: RuleContext): boolean {
  const name = nameOf(call.callee) ?? "";
  // A `reduce` that asks nothing takes all of them.
  const isAsking =
    name === "reduce" && /\bif\b|\?|\b(?:includes|startsWith|test)\(/.test(context.sourceCode.getText(call));
  return isAsking || TAKES_PART.has(name);
}

/** The secret in `env.API_SECRET`, and in `API_SECRET` after `const { API_SECRET } = env`. */
function secretRead(node: AstNode, context: RuleContext): string | undefined {
  const { key, owner } =
    node.type === "MemberExpression"
      ? { key: getMemberPropertyName(node), owner: node.object }
      : (pickedFrom(node, context) ?? {});
  if (key === undefined || !holdsSecret(key) || PUBLIC_PREFIX.test(key)) return undefined;
  return givesEnv(owner, key, context) ? key : undefined;
}

/** `JSON.stringify(process.env.API_SECRET)`: the name of the secret that a value of `define` holds. */
function inlinedSecretName(value: AstNode | undefined, context: RuleContext, depth = 0): string | undefined {
  let found: string | undefined;
  walkAst(resolveConstExpr(value, context), (node) => {
    // These say whether there is one, and not which.
    if (node.type === "UnaryExpression" || (node.type === "BinaryExpression" && node.operator !== "+")) return false;
    if (node.type === "CallExpression" && (nameOf(node.callee) === "Boolean" || takesPart(node, context))) return false;
    if (isPartName(node)) return false;
    // `process.env` as a whole holds every secret, and so does `loadEnv(mode, folder, "")`.
    if (isEnvObject(node)) found ??= "process.env";
    if (loads(node, "", context)) found ??= "loadEnv(…)";
    found ??= secretRead(node, context);
    // `Object.entries(env).map(…)` and `env.API_SECRET.trim()` go on with what is before the method.
    if (node.type === "MemberExpression" && node.parent?.callee !== node) return false;
    const made = node.type === "Identifier" ? resolveConstExpr(node, context) : undefined;
    // `const a = [a]` leads back to itself.
    if (made !== undefined && made !== node && depth < 5) found ??= inlinedSecretName(made, context, depth + 1);
    if (node.type === "ConditionalExpression") {
      for (const branch of [node.consequent, node.alternate]) {
        if (isAstNode(branch)) found ??= inlinedSecretName(branch, context, depth + 1);
      }
      return false;
    }
    return found === undefined;
  });
  return found;
}

/** Expo takes `ios.config` and `android.config` out of what it ships. */
function isStripped(node: AstNode): boolean {
  const propertyAround = (part: AstNode): AstNode | undefined =>
    closest(part.parent, ({ type }) => type === "Property");
  const owner = propertyAround(node);
  if (owner === undefined || getPropertyName(owner.key, owner.computed) !== "config") return false;
  const platform = propertyAround(owner);
  return /^(?:android|ios)$/.test(getPropertyName(platform?.key, platform?.computed) ?? "");
}

/** `envField.string({ context: "client", access: "public" })` in the config of Astro. */
function isClientField(node: unknown, context: RuleContext): boolean {
  const call = isAstNode(node) ? resolveConstExpr(node, context) : undefined;
  if (call?.type !== "CallExpression") return false;
  const { from, name = "" } = importedName(call.callee, context) ?? {};
  if (from !== "astro/config" || !name.startsWith("envField.")) return false;
  const side = getObjectProperty(resolveConstExpr(call.arguments?.[0], context), "context")?.value;
  return isAstNode(side) && resolveStaticString(side, context) === "client";
}

type Leak = readonly [node: AstNode, name: string];

/** Each secret in Expo's `extra`, however its parts are put together: `{ ...secrets }`, `isProd ? a : b`, `Object.assign`. */
function shippedSecrets(node: unknown, context: RuleContext, depth = 0): readonly Leak[] {
  const value = isAstNode(node) ? resolveConstExpr(node, context) : undefined;
  // `const extra = { ...extra }` leads back to itself.
  if (!isAstNode(node) || value === undefined || depth > 5) return [];
  const read = (part: unknown): readonly Leak[] => shippedSecrets(part, context, depth + 1);
  switch (value.type) {
    case "ObjectExpression":
      return (value.properties ?? []).flatMap((entry): readonly Leak[] => {
        if (entry.type === "SpreadElement")
          return read(entry.argument)
            .slice(0, 1)
            .map(([, name]) => [entry, name]);
        const name = isAstNode(entry.value) ? inlinedSecretName(entry.value, context) : undefined;
        return name === undefined ? [] : [[entry, name]];
      });
    case "ConditionalExpression":
      return [...read(value.consequent), ...read(value.alternate)];
    case "LogicalExpression":
      return [...read(value.left), ...read(value.right)];
    case "CallExpression": {
      const callee = unwrapExpression(value.callee);
      // Another function decides what it takes of `process.env`.
      if (getIdentifierName(unwrapExpression(callee?.object)) !== "Object") return [];
      if (getMemberPropertyName(callee) === "assign") return (value.arguments ?? []).flatMap(read);
      break;
    }
    default:
  }
  const name = inlinedSecretName(value, context);
  return name === undefined ? [] : [[node, name]];
}

export const noPublicEnvSecret: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow reading a secret-named environment variable under a browser-public prefix (`NEXT_PUBLIC_`, `NUXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_`, `GATSBY_`), which the bundler inlines into code every visitor downloads. Writing a secret into Vite's `define`, the `env` of a Next.js config, Nuxt's `runtimeConfig.public`, a client `envField` of Astro, the `extra` of an Expo config or a public variable of SvelteKit's `defineEnvVars` does the same.",
    },
    messages: {
      publicSecret:
        "`{{name}}` has a public prefix, so the bundler inlines its value into browser code that every visitor downloads. Drop the prefix and read the secret only in server code.",
      inlinedSecret:
        "{{place}} writes the value of `{{name}}` into the code that every visitor downloads. Take it out, and read the secret only in server code.",
      publicConfig:
        "`{{name}}` is a secret in a config that every visitor's browser gets. Take it out of `runtimeConfig.public` in Nuxt, drop `public: true` in SvelteKit's `defineEnvVars`, or write `context: \"server\"` in Astro's `envField`, and read it only in server code.",
      shippedSecret:
        "Expo ships `extra` inside the app, so everyone who installs it can read the value of `{{name}}`. Take it out, and read the secret only in server code.",
    },
    schema: [],
  },
  create(context) {
    let isVite = VITE_FILE.test(context.filename);
    let isExpo = EXPO_FILE.test(context.filename);
    const isNext = NEXT_FILE.test(context.filename);
    const isNuxt = NUXT_FILE.test(context.filename);

    /** `process.env`, or the `env` or the whole of a SvelteKit module. */
    const isPublicEnv = (given: AstNode | null | undefined): boolean => {
      const node = resolveConstExpr(given, context);
      const { from = "", name } = isEnvObject(node) ? {} : (importedName(node, context) ?? {});
      return isEnvObject(node) || (KIT_PUBLIC_MODULES.has(from) && (name === "env" || name === "default"));
    };

    /**
     * `runtimeConfig: { public: { … } }`: a secret by its name, or one of the environment by its value. A name has the
     * keys around it: `serviceRole.key` is a secret, and `password.minLength` is none.
     */
    const checkPublicConfig = (config: AstNode, around: readonly AstNode[] = [], keys = ""): void => {
      for (const entry of config.properties ?? []) {
        const isSpread = entry.type === "SpreadElement";
        const given = isSpread ? entry.argument : entry.value;
        if (!isAstNode(given)) continue;
        const key = isSpread ? keys : `${keys}${keys && "."}${getPropertyName(entry.key, entry.computed) ?? ""}`;
        const value = resolveConstExpr(given, context);
        if (value?.type === "ObjectExpression") {
          // `const shared = { ...shared }` leads back to itself.
          if (!around.includes(value)) checkPublicConfig(value, [...around, config], key);
          continue;
        }
        // `{ passwordPolicy: { minSymbols: 2, isStrict: true } }`: a secret is a text.
        const isText = value?.type !== "Literal" || typeof value.value === "string";
        const isSecret = !isSpread && isText && holdsSecret(key.replaceAll(CAMEL_HUMP, "_").toUpperCase());
        const name = isSecret ? key : inlinedSecretName(given, context);
        if (name !== undefined) context.report({ node: entry, messageId: "publicConfig", data: { name } });
      }
    };

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source) ?? "";
        isVite ||= VITE_PACKAGES.has(source);
        isExpo ||= source === "expo/config";
        if (!KIT_PUBLIC_MODULES.has(source)) return;
        for (const specifier of node.specifiers ?? []) {
          const name = publicSecretName(getPropertyName(specifier.imported));
          if (name !== undefined) context.report({ node: specifier, messageId: "publicSecret", data: { name } });
        }
      },
      Property(node) {
        const option = getPropertyName(node.key, node.computed);
        if (isNuxt && option === "runtimeConfig" && isAstNode(node.value)) {
          const shown = getObjectProperty(resolveConstExpr(node.value, context), "public")?.value;
          const config = isAstNode(shown) ? resolveConstExpr(shown, context) : undefined;
          if (config !== undefined) checkPublicConfig(config);
        }
        if (isNext && option === "env") {
          for (const [part, name] of shippedSecrets(node.value, context)) {
            context.report({ node: part, messageId: "inlinedSecret", data: { name, place: "Next's `env`" } });
          }
        }
        if (option !== undefined && holdsSecret(option) && isClientField(node.value, context)) {
          context.report({ node, messageId: "publicConfig", data: { name: option } });
        }
        const isExtra = option === "extra" && isExpo;
        if (option !== "define" && !isExtra) return;
        // `vite: { define }` in the config of Astro and others.
        const inVite = (part: AstNode): boolean => part.type === "Property" && getPropertyName(part.key) === "vite";
        if (!isExtra && !isVite && closest(node.parent, inVite) === undefined) return;
        if (isExtra) {
          if (isStripped(node)) return;
          for (const [part, name] of shippedSecrets(node.value, context)) {
            context.report({ node: part, messageId: "shippedSecret", data: { name } });
          }
          return;
        }
        const defined = isAstNode(node.value) ? resolveConstExpr(node.value, context) : undefined;
        if (defined?.type !== "ObjectExpression") return;
        for (const entry of defined.properties ?? []) {
          const name = isAstNode(entry.value) ? inlinedSecretName(entry.value, context) : undefined;
          if (name !== undefined)
            context.report({ node: entry, messageId: "inlinedSecret", data: { name, place: "Vite's `define`" } });
        }
      },
      CallExpression(node) {
        const { from, name: called } = importedName(node.callee, context) ?? {};
        if (called !== "defineEnvVars" || from !== "@sveltejs/kit/env") return;
        for (const entry of resolveConstExpr(node.arguments?.[0], context)?.properties ?? []) {
          const name = getPropertyName(entry.key, entry.computed) ?? "";
          const options = isAstNode(entry.value) ? resolveConstExpr(entry.value, context) : undefined;
          const isPublic = getObjectProperty(options, "public")?.value;
          if (!holdsSecret(name) || !isAstNode(isPublic) || resolveStaticBoolean(isPublic, context) !== true) continue;
          context.report({ node: entry, messageId: "publicConfig", data: { name } });
        }
      },
      MemberExpression(node) {
        const name = publicSecretName(getPropertyName(node.property, Boolean(node.computed)));
        if (name !== undefined && isPublicEnv(node.object))
          context.report({ node, messageId: "publicSecret", data: { name } });
      },
      VariableDeclarator(node) {
        if (node.id?.type !== "ObjectPattern" || !isPublicEnv(node.init)) return;
        for (const prop of node.id.properties ?? []) {
          const key = prop.type === "Property" ? getPropertyName(prop.key, Boolean(prop.computed)) : undefined;
          const name = publicSecretName(key);
          if (name !== undefined) context.report({ node: prop, messageId: "publicSecret", data: { name } });
        }
      },
    };
  },
};
