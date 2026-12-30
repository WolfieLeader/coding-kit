import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  nameOf,
  resolveConstExpr,
  resolveStaticString,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { isGuarded } from "../origin.ts";
import { namesSecret } from "../sensitive-names.ts";

const EFFECT_UI_SOURCE = /^effect\/ui(?:\/|$)/;
// Effect UI escapes text children and attribute values, and drops `javascript:` URLs. These names skip that.
const RAW_HTML_PROPERTIES = new Set(["innerHTML", "outerHTML", "srcdoc"]);
const EVENT_ATTRIBUTE = /^on[a-z]/i;
// `h` leaves these tags out on purpose; `h.el(tag)` builds them with raw text.
const RAW_ELEMENTS = new Set(["script", "style"]);
/** Names that hold a secret here, and aren't in the shared list. */
const SECRET_KEYS = new Set(["apisecret", "idtoken", "otp", "passcode", "totp"]);
/** The constructors that take the fields of a message or a model: `Schema.Struct({ … })`. */
const TAKES_FIELDS = new Set(["Class", "Struct", "TaggedClass", "TaggedStruct"]);
/** Attributes that load what their URL holds. */
const URL_ATTRIBUTE = /^(?:action|data|formaction|href|src|xlink:href)$/i;
const HTML_IN_URL = /^\s*data:text\/html/i;
const NON_TEXT_SCHEMAS = new Set(["Boolean", "Number", "BigInt", "Date", "DateTimeUtc"]);
// `@effect/ui-devtools` 4.2.1 modules whose Layers run the inspector, its MCP server or its log socket.
const DEVTOOLS_SOURCE = /^@effect\/ui-devtools(?:\/|$)/;
const DEVTOOLS_MODULES = new Set(["DevTools", "DevToolsServer", "DevToolsHeadless"]);
const DEVTOOLS_LAYERS = new Set(["layer", "layerWebSocket"]);
const DEV_ENTRY_FILE = /\.dev\.[cm]?[jt]sx?$/;

function isSecretKey(key: string): boolean {
  return namesSecret(key) || SECRET_KEYS.has(splitWords(key).join(""));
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

const DEV_NAME = /^(?:DEV|isDev(?:elopment)?)$/;
const PROD_NAME = /^(?:PROD|isProd(?:uction)?)$/;

/** Whether this part of a test says that the build is no production one: `isDev`, `!PROD`, `NODE_ENV !== "production"`. */
function saysDevelopment(part: AstNode, negated: boolean): boolean {
  const name = nameOf(part) ?? "";
  if (DEV_NAME.test(name)) return !negated;
  if (PROD_NAME.test(name)) return negated;
  const sides = part.type === "BinaryExpression" ? [part.left, part.right].map((side) => unwrapExpression(side)) : [];
  const mode = sides.map((side) => getStringValue(side)).find((text) => text !== undefined);
  if (mode === undefined || !sides.some((side) => /^(?:MODE|NODE_ENV)$/.test(nameOf(side) ?? ""))) return false;
  const isEqual = /^===?$/.test(part.operator ?? "") !== negated;
  return mode === "production" ? !isEqual : isEqual && mode !== "";
}

/** True when a development flag chooses this call, or the file is a development-only entry. */
function isDevelopmentOnly(node: AstNode, context: RuleContext): boolean {
  return DEV_ENTRY_FILE.test(context.filename) || isGuarded(node, context, saysDevelopment);
}

/** `Struct` for `Schema.Struct`, `S.Struct` under another name, and a `Struct` of `effect/Schema`. */
function schemaMethod(callee: AstNode | undefined, context: RuleContext): string | undefined {
  const { from, name } = importedName(callee, context) ?? {};
  if (from === "effect/Schema") return name;
  if (from !== undefined) return from === "effect" && name?.startsWith("Schema.") === true ? name.slice(7) : undefined;
  return getIdentifierName(unwrapExpression(callee?.object)) === "Schema" ? getMemberPropertyName(callee) : undefined;
}

/** The fields in `Schema.Struct(fields)`, `Schema.TaggedStruct("SignIn", fields)` and `Schema.Class("User")(fields)`. */
function schemaFields(call: AstNode, context: RuleContext): AstNode | undefined {
  let callee = unwrapExpression(call.callee);
  if (callee?.type === "CallExpression") callee = unwrapExpression(callee.callee);
  if (!TAKES_FIELDS.has(schemaMethod(callee, context) ?? "")) return undefined;
  const given = (call.arguments ?? []).map((part) => resolveConstExpr(part, context));
  return given.find((part) => part?.type === "ObjectExpression");
}

/** The text that a URL starts with: `data:text/html,` in ``data:text/html,${page}``. */
function startOf(node: AstNode | undefined, context: RuleContext): string {
  const value = resolveConstExpr(node, context);
  const [first] = value?.type === "TemplateLiteral" ? (value.quasis ?? []) : [];
  return first?.value.cooked ?? resolveStaticString(value, context) ?? "";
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
        "`{{name}}` puts HTML into the page, with none of Effect UI's escaping. Build the markup with `h` elements and `children`, or render trusted Markdown with `Markdown`.",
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

    /** A name that takes HTML, in any case as an attribute (`SRCDOC`), and a URL that holds a page of its own. */
    const isRawHtml = (name: string, value: AstNode | undefined, isAttribute: boolean): boolean =>
      RAW_HTML_PROPERTIES.has(name) ||
      name.toLowerCase() === "srcdoc" ||
      (isAttribute && URL_ATTRIBUTE.test(name) && HTML_IN_URL.test(startOf(value, context)));

    const checkObjectKeys = (object: AstNode | undefined, checkEvents: boolean): void => {
      if (object?.type !== "ObjectExpression") return;
      for (const property of object.properties ?? []) {
        if (property.type !== "Property") continue;
        const name = getPropertyName(property.key, Boolean(property.computed));
        if (name === undefined) continue;
        const value = isAstNode(property.value) ? property.value : undefined;
        if (isRawHtml(name, value, checkEvents)) {
          context.report({ node: property, messageId: "rawHtml", data: { name } });
        } else if (checkEvents && EVENT_ATTRIBUTE.test(name)) {
          context.report({ node: property, messageId: "eventAttribute", data: { name, event: name.slice(2) } });
        }
      }
    };

    const checkFields = (fields: AstNode): void => {
      for (const property of fields.properties ?? []) {
        if (property.type !== "Property" || !isAstNode(property.value)) continue;
        const name = getPropertyName(property.key, Boolean(property.computed));
        if (name === undefined || !isSecretKey(name) || keepsSecretOutOfState(property.value)) continue;
        context.report({ node: property, messageId: "secretNotRedacted", data: { name } });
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
        const fields = importsEffectUi ? schemaFields(node, context) : undefined;
        if (fields !== undefined) {
          checkFields(fields);
          return;
        }
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (reportDevtoolsLayer(node, callee, method)) return;
        if (!importsEffectUi) return;
        const first = node.arguments?.[0];

        if (method === "prop" || method === "attr") {
          const name = staticName(first, context);
          if (name === undefined) return;
          if (isRawHtml(name, node.arguments?.[1], method === "attr")) {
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
      },
    };
  },
};
