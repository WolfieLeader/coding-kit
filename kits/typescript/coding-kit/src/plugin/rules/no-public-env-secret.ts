import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  isGlobalOrBareIdentifier,
  unwrapExpression,
  type AstNode,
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

/** The name when it is a secret under a public prefix. */
function publicSecretName(name = ""): string | undefined {
  const isSecret = SECRET_WORD.test(name) && (HOLDS_ONE.test(name) || !HOLDS_NONE.test(name));
  return PUBLIC_PREFIX.test(name) && isSecret ? name : undefined;
}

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

export const noPublicEnvSecret: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow reading a secret-named environment variable under a browser-public prefix (`NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_`, `GATSBY_`), which the bundler inlines into code every visitor downloads.",
    },
    messages: {
      publicSecret:
        "`{{name}}` has a public prefix, so the bundler inlines its value into browser code that every visitor downloads. Drop the prefix and read the secret only in server code.",
    },
    schema: [],
  },
  create(context) {
    return {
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
