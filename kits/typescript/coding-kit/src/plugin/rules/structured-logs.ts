import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isStaticString,
  splitWords,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { namesSecret } from "../sensitive-names.ts";

const CONSOLE_METHODS = new Set(["log", "info", "warn", "error", "debug"]);
const LOGGER_METHODS = new Set(["trace", "debug", "info", "warn", "error", "fatal"]);
const EFFECT_LOG_METHODS = new Set(["log", "logTrace", "logDebug", "logInfo", "logWarning", "logError", "logFatal"]);

const LOGGER_RECEIVER_PATTERN = /^(?:logger|log|pino|consola)$|(?:Logger|Log)$/;

/** Words of a helper or a value that hides a secret: `redact(…)`, `maskedToken`, `createHash(…).digest()`. */
const HIDES = new Set(["redact", "redacted", "mask", "masked", "hash", "hashed", "digest", "sha256"]);
/** The last word of a value that tells about a secret, and is not the secret: `secret.name`. */
const DESCRIBES = new Set(["name", "id", "type", "kind", "length"]);

/** The name of the variable, the property or the function that a value comes from. */
function valueName(node: AstNode | undefined): string | undefined {
  const source = node?.type === "CallExpression" ? unwrapExpression(node.callee) : node;
  return source?.type === "MemberExpression" ? getMemberPropertyName(source) : getIdentifierName(source);
}

/** Whether a value under a secret's name shows no secret: a fixed value, a yes or no, a hash, or its name. */
function hidesSecret(node: AstNode | undefined): boolean {
  let value = unwrapExpression(node);
  if (value?.type === "AwaitExpression") value = unwrapExpression(value.argument);
  if (value === undefined || value.type === "Literal") return true;
  if (value.type === "UnaryExpression") return value.operator === "!" || value.operator === "typeof";
  const callee = value.type === "CallExpression" ? unwrapExpression(value.callee) : undefined;
  if (callee?.type === "MemberExpression" && getIdentifierName(unwrapExpression(callee.object)) === "Redacted")
    return getMemberPropertyName(callee) === "make";
  const words = splitWords(valueName(value) ?? "");
  return words.some((word) => HIDES.has(word)) || (callee === undefined && DESCRIBES.has(words.at(-1) ?? ""));
}

const REQUEST_MESSAGES = new Map([
  ["headers", "rawHeaders"],
  ["url", "rawUrl"],
  ["originalUrl", "rawUrl"],
]);

/** An error carries the request that we sent: `error.request.url`. */
const ERROR_NAME = /^(?:e|err|error|cause)$|(?:Err|Error)$/;

/** The message for a request's headers or URL (`req.headers`, `c.req.url`), or `undefined`. */
function rawRequestMessage(node: AstNode | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "MemberExpression") return undefined;
  const holder = unwrapExpression(target.object);
  const name = extractReceiverName(holder);
  if (name !== "req" && name !== "request") return undefined;
  if (holder?.type === "MemberExpression" && ERROR_NAME.test(extractReceiverName(holder.object) ?? ""))
    return undefined;
  return REQUEST_MESSAGES.get(getMemberPropertyName(target) ?? "");
}

function checkLogObjectForSecrets(context: RuleContext, objNode: AstNode | undefined): void {
  const obj = unwrapExpression(objNode);
  if (obj?.type !== "ObjectExpression") return;
  for (const prop of obj.properties ?? []) {
    if (prop.type !== "Property") continue;
    const keyName = getPropertyName(prop.key, Boolean(prop.computed));
    const valNode = isAstNode(prop.value) ? prop.value : undefined;
    if (keyName !== undefined && namesSecret(keyName) && !hidesSecret(valNode)) {
      context.report({ node: prop, messageId: "sensitiveField", data: { field: keyName } });
      continue;
    }
    const messageId = rawRequestMessage(valNode);
    if (messageId !== undefined) context.report({ node: prop, messageId });
  }
}

function containsStringPart(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (getStringValue(target) !== undefined || target.type === "TemplateLiteral") return true;
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return containsStringPart(target.left) || containsStringPart(target.right);
  }
  return false;
}

function isInterpolatedOrConcatenatedMessage(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "TemplateLiteral" && (target.expressions?.length ?? 0) > 0) {
    return true;
  }
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return containsStringPart(target) && !isStaticString(target);
  }
  return false;
}

function extractReceiverName(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Identifier") return getIdentifierName(target);
  if (target.type === "MemberExpression") return getMemberPropertyName(target);
  return undefined;
}

function checkRequiredConsoleFields(context: RuleContext, obj: AstNode, requiredFields: readonly string[]): void {
  if (requiredFields.length === 0) return;
  const props = obj.properties ?? [];
  if (props.some((p) => p.type === "SpreadElement")) return;
  const present = new Set<string>();
  for (const prop of props) {
    if (prop.type === "Property") {
      const key = getPropertyName(prop.key, Boolean(prop.computed));
      if (key !== undefined) present.add(key);
    }
  }
  for (const field of requiredFields) {
    if (!present.has(field)) {
      context.report({ node: obj, messageId: "missingRequiredField", data: { field } });
    }
  }
}

export const structuredLogs: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow raw console logging and interpolated log messages; require structured fields with static messages.",
    },
    messages: {
      noConsole:
        "Avoid console.{{method}}() in production code; use the structured logger with a fields object and a static message string.",
      interpolatedLog:
        "Do not interpolate variables into log messages; pass structured fields as an object and a static message string (e.g., logger.info({ id }, 'user loaded')).",
      sensitiveField:
        "Do not log sensitive field `{{field}}` directly. Wrap secrets with `Redacted.make(...)`, redact keys before logging, or omit the field.",
      rawHeaders:
        "Do not log raw request headers (`req.headers` / `request.headers`), which contain Authorization tokens and cookies. Pick explicit non-sensitive headers instead.",
      rawUrl:
        "Do not log a request's whole URL: its query carries tokens, OAuth codes and signed parameters. Log the path (`new URL(req.url).pathname`) instead.",
      missingRequiredField: "Structured console log object is missing required field `{{field}}`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowConsole: { type: "boolean" },
          allowStructuredConsole: { type: "boolean" },
          requiredFields: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const firstOpt = context.options?.[0];
    const allowConsole =
      typeof firstOpt === "object" &&
      firstOpt !== null &&
      "allowConsole" in firstOpt &&
      (firstOpt as { readonly allowConsole?: unknown }).allowConsole === true;
    const allowStructuredConsole =
      typeof firstOpt === "object" &&
      firstOpt !== null &&
      "allowStructuredConsole" in firstOpt &&
      (firstOpt as { readonly allowStructuredConsole?: unknown }).allowStructuredConsole === true;
    const rawRequired =
      typeof firstOpt === "object" && firstOpt !== null && "requiredFields" in firstOpt
        ? (firstOpt as { readonly requiredFields?: unknown }).requiredFields
        : undefined;
    const requiredFields: string[] = [];
    if (Array.isArray(rawRequired)) {
      for (const f of rawRequired) {
        if (typeof f === "string" && f.length > 0) requiredFields.push(f);
      }
    }

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;

        const method = getMemberPropertyName(callee);
        if (method === undefined) return;

        const args = node.arguments ?? [];

        if (!allowConsole && isGlobalOrBareIdentifier(callee.object, "console") && CONSOLE_METHODS.has(method)) {
          const firstArg = unwrapExpression(args[0]);
          if (allowStructuredConsole && args.length === 1 && firstArg?.type === "ObjectExpression") {
            checkLogObjectForSecrets(context, firstArg);
            checkRequiredConsoleFields(context, firstArg, requiredFields);
            return;
          }
          context.report({ node, messageId: "noConsole", data: { method } });
          return;
        }

        if (args.length === 0) return;

        if (getIdentifierName(unwrapExpression(callee.object)) === "Effect" && EFFECT_LOG_METHODS.has(method)) {
          const first = args[0];
          if (first !== undefined && isInterpolatedOrConcatenatedMessage(first)) {
            context.report({ node: first, messageId: "interpolatedLog" });
          }
          for (const arg of args) {
            checkLogObjectForSecrets(context, arg);
          }
          return;
        }

        if (!LOGGER_METHODS.has(method)) return;
        const receiverName = extractReceiverName(callee.object);
        if (receiverName === undefined || !LOGGER_RECEIVER_PATTERN.test(receiverName)) return;

        const first = unwrapExpression(args[0]);
        if (first !== undefined && isInterpolatedOrConcatenatedMessage(first)) {
          context.report({ node: first, messageId: "interpolatedLog" });
          return;
        }

        if (first?.type === "ObjectExpression") {
          checkLogObjectForSecrets(context, first);
          const second = args[1];
          if (second !== undefined && isInterpolatedOrConcatenatedMessage(second)) {
            context.report({ node: second, messageId: "interpolatedLog" });
          }
        }
      },
    };
  },
};
