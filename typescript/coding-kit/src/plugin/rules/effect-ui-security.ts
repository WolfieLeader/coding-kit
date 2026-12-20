import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const EFFECT_UI_SOURCE = /^effect\/ui(?:\/|$)/;
// Effect UI escapes text children and attribute values, and drops `javascript:` URLs. These names skip that.
const RAW_HTML_PROPERTIES = new Set(["innerHTML", "outerHTML", "srcdoc"]);
const EVENT_ATTRIBUTE = /^on[a-z]/i;
// `h` leaves these tags out on purpose; `h.el(tag)` builds them with raw text.
const RAW_ELEMENTS = new Set(["script", "style"]);
const SECRET_LAST_WORDS = new Set(["password", "passcode", "passphrase"]);
const SECRET_KEYS = new Set([
  "secret",
  "clientsecret",
  "apikey",
  "apisecret",
  "privatekey",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "sessiontoken",
  "otp",
  "totp",
]);
const NON_TEXT_SCHEMAS = new Set(["Boolean", "Number", "BigInt", "Date", "DateTimeUtc"]);
// `@effect/ui-devtools` 4.2.1 modules whose Layers run the inspector, its MCP server or its log socket.
const DEVTOOLS_SOURCE = /^@effect\/ui-devtools(?:\/|$)/;
const DEVTOOLS_MODULES = new Set(["DevTools", "DevToolsServer", "DevToolsHeadless"]);
const DEVTOOLS_LAYERS = new Set(["layer", "layerWebSocket"]);
// A development flag in a condition (Vite's `import.meta.env.DEV`, `NODE_ENV`, an `isDev` name), or a dev-only entry.
const DEV_FLAG = /\bimport\.meta\.env\.DEV\b|\bNODE_ENV\b|\bisDev(?:elopment)?\b/;
const DEV_ENTRY_FILE = /\.dev\.[cm]?[jt]sx?$/;
const CAMEL_BOUNDARY = /([a-z\d])([A-Z])/g;
const WORD_SEPARATORS = /[\s_-]+/;

function isSecretKey(key: string): boolean {
  const words = key.replaceAll(CAMEL_BOUNDARY, "$1 $2").toLowerCase().split(WORD_SEPARATORS);
  const last = words.at(-1);
  return (last !== undefined && SECRET_LAST_WORDS.has(last)) || SECRET_KEYS.has(words.join(""));
}

function keepsSecretOutOfState(value: AstNode): boolean {
  const target = unwrapExpression(value);
  if (target?.type === "MemberExpression" && NON_TEXT_SCHEMAS.has(getMemberPropertyName(target) ?? "")) return true;
  let redacted = false;
  walkAst(target, (node) => {
    const name = node.type === "MemberExpression" ? getMemberPropertyName(node) : getIdentifierName(node);
    if (name?.startsWith("Redacted") === true) redacted = true;
    return !redacted;
  });
  return redacted;
}

function devtoolsModuleLocals(node: AstNode, source: string, out: Set<string>): void {
  const module = source.split("/").at(-1) ?? "";
  for (const spec of node.specifiers ?? []) {
    const local = getIdentifierName(spec.local);
    if (local === undefined) continue;
    const imported = spec.type === "ImportSpecifier" ? getPropertyName(spec.imported) : module;
    if (imported !== undefined && DEVTOOLS_MODULES.has(imported)) out.add(local);
  }
}

/** True when a development flag chooses this call, or the file is a development-only entry. */
function isDevelopmentOnly(node: AstNode, context: RuleContext): boolean {
  if (DEV_ENTRY_FILE.test(context.filename ?? "")) return true;
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    const condition =
      current.type === "ConditionalExpression" || current.type === "IfStatement"
        ? current.test
        : current.type === "LogicalExpression"
          ? current.left
          : undefined;
    if (isAstNode(condition) && DEV_FLAG.test(context.sourceCode.getText(condition))) return true;
  }
  return false;
}

function staticName(node: AstNode | null | undefined, context: RuleContext): string | undefined {
  return getStringValue(resolveConstExpr(node, context));
}

export const effectUiSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Effect UI safety: no raw-HTML properties, inline event attributes or script and style elements built from strings, secret fields kept as `Schema.Redacted`, and DevTools only in development.",
    },
    messages: {
      rawHtml:
        "`{{name}}` puts its value into the page as HTML, with none of Effect UI's escaping. Build the markup with `h` elements and `children`, or render trusted Markdown with `Markdown`.",
      eventAttribute:
        'An `{{name}}` attribute is inline script, and Effect UI writes it verbatim. Handle the event with `.on("{{event}}", …)`.',
      rawElement:
        '`h.el("{{name}}", …)` writes its text as an inline {{name}} with no escaping. Ship code and CSS as files, and set head entries through the component\'s `head` with `HtmlHead`.',
      secretNotRedacted:
        "`{{name}}` holds a secret, and Effect UI ships Model, props and message fields to the browser in the server-rendered state and restores them on back and forward. Use `Schema.Redacted(…)`.",
      devtoolsInProduction:
        "`{{name}}(…)` runs the Effect UI DevTools in production: an inspector for every visitor, page tools that read the app's state, and with `dispatch` on, tools that send it messages. Choose it with a development flag (`import.meta.env.DEV ? DevTools.layer() : Layer.empty`) or provide it from a development-only entry such as `main.dev.ts`.",
    },
    schema: [],
  },
  create(context) {
    let importsEffectUi = false;
    // Local names bound to a DevTools module.
    const devtools = new Set<string>();

    const checkObjectKeys = (object: AstNode | undefined, checkEvents: boolean): void => {
      if (object?.type !== "ObjectExpression") return;
      for (const property of object.properties ?? []) {
        if (property.type !== "Property") continue;
        const name = getPropertyName(property.key, Boolean(property.computed));
        if (name === undefined) continue;
        if (RAW_HTML_PROPERTIES.has(name)) {
          context.report({ node: property, messageId: "rawHtml", data: { name } });
        } else if (checkEvents && EVENT_ATTRIBUTE.test(name)) {
          context.report({ node: property, messageId: "eventAttribute", data: { name, event: name.slice(2) } });
        }
      }
    };

    // True when the call is a DevTools Layer, reported unless development only.
    const reportDevtoolsLayer = (node: AstNode, callee: AstNode, method: string | undefined): boolean => {
      const host = getIdentifierName(unwrapExpression(callee.object));
      if (host === undefined || !devtools.has(host) || !DEVTOOLS_LAYERS.has(method ?? "")) return false;
      if (!isDevelopmentOnly(node, context)) {
        context.report({ node, messageId: "devtoolsInProduction", data: { name: `${host}.${method ?? ""}` } });
      }
      return true;
    };

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && EFFECT_UI_SOURCE.test(source)) importsEffectUi = true;
        if (source !== undefined && DEVTOOLS_SOURCE.test(source)) devtoolsModuleLocals(node, source, devtools);
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (reportDevtoolsLayer(node, callee, method)) return;
        if (!importsEffectUi) return;
        const first = node.arguments?.[0];

        if (method === "prop" || method === "attr") {
          const name = staticName(first, context);
          if (name === undefined) return;
          if (RAW_HTML_PROPERTIES.has(name)) {
            context.report({ node, messageId: "rawHtml", data: { name } });
          } else if (method === "attr" && EVENT_ATTRIBUTE.test(name)) {
            context.report({ node, messageId: "eventAttribute", data: { name, event: name.slice(2) } });
          }
          return;
        }
        if (method === "props" || method === "attrs") {
          checkObjectKeys(resolveConstExpr(first, context), method === "attrs");
          return;
        }
        if (method === "el") {
          const tag = staticName(first, context)?.toLowerCase();
          if (tag !== undefined && RAW_ELEMENTS.has(tag)) {
            context.report({ node, messageId: "rawElement", data: { name: tag } });
          }
          return;
        }
        if (method === "Struct" && getIdentifierName(unwrapExpression(callee.object)) === "Schema") {
          const fields = resolveConstExpr(first, context);
          if (fields?.type !== "ObjectExpression") return;
          for (const property of fields.properties ?? []) {
            if (property.type !== "Property" || !isAstNode(property.value)) continue;
            const name = getPropertyName(property.key, Boolean(property.computed));
            if (name === undefined || !isSecretKey(name) || keepsSecretOutOfState(property.value)) continue;
            context.report({ node: property, messageId: "secretNotRedacted", data: { name } });
          }
        }
      },
    };
  },
};
