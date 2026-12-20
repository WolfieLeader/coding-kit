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

function staticName(node: AstNode | null | undefined, context: RuleContext): string | undefined {
  return getStringValue(resolveConstExpr(node, context));
}

export const effectUiSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Effect UI safety: no raw-HTML properties, inline event attributes or script and style elements built from strings, and secret fields kept as `Schema.Redacted`.",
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
    },
    schema: [],
  },
  create(context) {
    let importsEffectUi = false;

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

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && EFFECT_UI_SOURCE.test(source)) importsEffectUi = true;
      },
      CallExpression(node) {
        if (!importsEffectUi) return;
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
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
