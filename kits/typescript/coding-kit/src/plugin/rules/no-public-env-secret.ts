import {
  closest,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isPartName,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

// The prefixes bundlers inline into browser code: Next.js `NEXT_PUBLIC_`, Vite `VITE_`, Astro and SvelteKit `PUBLIC_`,
// Expo `EXPO_PUBLIC_`, Create React App `REACT_APP_` and Gatsby `GATSBY_`.
const PUBLIC_PREFIX = /^(?:NEXT_PUBLIC|VITE|PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY)_/;
const SECRET_WORD = /SECRET|PASSWORD|PRIVATE_KEY|SERVICE_ROLE/;
/** `RESET_PASSWORD_URL`, `PASSWORD_MIN_LENGTH` and `ENABLE_PASSWORD_LOGIN` say something about one, and hold none. */
const HOLDS_NONE = /_(?:LENGTH|LOGIN|URL)$/;
/** `SECRET_WEBHOOK_URL` is itself the secret, and `DB_PASSWORD_URL` has the password in it. */
const HOLDS_ONE = /SECRET|PRIVATE_KEY|SERVICE_ROLE|_(?:DB|DATABASE)_/;

function holdsSecret(name: string): boolean {
  return SECRET_WORD.test(name) && (HOLDS_ONE.test(name) || !HOLDS_NONE.test(name));
}

/** The name when it is a secret under a public prefix. */
function publicSecretName(name = ""): string | undefined {
  return PUBLIC_PREFIX.test(name) && holdsSecret(name) ? name : undefined;
}

const VITE_PACKAGES = new Set(["vite", "vite-plus", "vitest/config"]);
const VITE_FILE = /(?:^|[\\/])vite(?:st)?\.config\.[cm]?[jt]s$/;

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

export const noPublicEnvSecret: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow reading a secret-named environment variable under a browser-public prefix (`NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_`, `GATSBY_`), which the bundler inlines into code every visitor downloads, and writing a secret into Vite's `define`, which does the same.",
    },
    messages: {
      publicSecret:
        "`{{name}}` has a public prefix, so the bundler inlines its value into browser code that every visitor downloads. Drop the prefix and read the secret only in server code.",
      inlinedSecret:
        "Vite's `define` writes the value of `{{name}}` into the code that every visitor downloads. Take it out, and read the secret only in server code.",
    },
    schema: [],
  },
  create(context) {
    let isVite = VITE_FILE.test(context.filename);
    return {
      ImportDeclaration(node) {
        isVite ||= VITE_PACKAGES.has(getStringValue(node.source) ?? "");
      },
      Property(node) {
        if (getPropertyName(node.key, node.computed) !== "define") return;
        // `vite: { define }` in the config of Astro and others.
        const inVite = (part: AstNode): boolean => part.type === "Property" && getPropertyName(part.key) === "vite";
        if (!isVite && closest(node.parent, inVite) === undefined) return;
        const defined = isAstNode(node.value) ? resolveConstExpr(node.value, context) : undefined;
        if (defined?.type !== "ObjectExpression") return;
        for (const entry of defined.properties ?? []) {
          const name = isAstNode(entry.value) ? inlinedSecretName(entry.value, context) : undefined;
          if (name !== undefined) context.report({ node: entry, messageId: "inlinedSecret", data: { name } });
        }
      },
      MemberExpression(node) {
        if (!isEnvObject(node.object)) return;
        const name = publicSecretName(getPropertyName(node.property, Boolean(node.computed)));
        if (name !== undefined) context.report({ node, messageId: "publicSecret", data: { name } });
      },
      VariableDeclarator(node) {
        if (node.id?.type !== "ObjectPattern" || !isEnvObject(node.init)) return;
        for (const prop of node.id.properties ?? []) {
          const key = prop.type === "Property" ? getPropertyName(prop.key, Boolean(prop.computed)) : undefined;
          const name = publicSecretName(key);
          if (name !== undefined) context.report({ node: prop, messageId: "publicSecret", data: { name } });
        }
      },
    };
  },
};
