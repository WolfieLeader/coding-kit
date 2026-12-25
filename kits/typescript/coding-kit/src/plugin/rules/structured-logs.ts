import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isClientStatement,
  isGlobalOrBareIdentifier,
  isStaticString,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { hidesSecret, namesSecret } from "../sensitive-names.ts";

const CONSOLE_METHODS = new Set(["log", "info", "warn", "error", "debug"]);
const ERROR_METHODS = new Set(["error", "fatal"]);
const LOGGER_METHODS = new Set(["trace", "debug", "info", "warn", "error", "fatal"]);
const EFFECT_LOG_METHODS = new Set(["log", "logTrace", "logDebug", "logInfo", "logWarning", "logError", "logFatal"]);

const LOGGER_RECEIVER_PATTERN = /^(?:logger|log|pino|consola)$|(?:Logger|Log)$/;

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

/** Adds the fields that the code writes, in the object itself or in a const of this file that it spreads. */
function collectFields(node: AstNode | null | undefined, context: RuleContext, fields: Set<string>, depth = 4): void {
  const obj = resolveConstExpr(node, context);
  if (obj?.type !== "ObjectExpression" || depth === 0) return;
  for (const prop of obj.properties ?? []) {
    if (prop.type === "SpreadElement") collectFields(prop.argument, context, fields, depth - 1);
    const key = getPropertyName(prop.key, Boolean(prop.computed));
    if (key !== undefined) fields.add(key);
  }
}

/** `err`, `new CardError()`, `toError(problem)`, and what a `catch` gets. */
function isError(node: AstNode | undefined, context: RuleContext): boolean {
  if (ERROR_NAME.test(extractReceiverName(node) ?? "")) return true;
  const value = resolveConstExpr(node, context);
  if (value?.type === "NewExpression" || value?.type === "CallExpression") {
    return ERROR_NAME.test(extractReceiverName(value.callee) ?? "");
  }
  return value !== undefined && findVariable(value, context)?.defs?.[0]?.node?.type === "CatchClause";
}

/** Reports each required field that a log call doesn't write. What another file spreads into it is no proof. */
function checkRequiredFields(
  context: RuleContext,
  node: AstNode,
  args: readonly AstNode[],
  required: readonly string[],
  messageId: "missingErrorField" | "missingRequiredField",
): void {
  if (required.length === 0) return;
  const fields = new Set<string>();
  for (const arg of args) collectFields(arg, context, fields);
  // `logger.error(err, "failed")`: Pino keeps an error that comes first under `err`, and drops one after the message.
  const givesError = isError(args[0], context);
  for (const field of required) {
    if (!fields.has(field) && !(givesError && field === "err")) context.report({ node, messageId, data: { field } });
  }
}

/** Who reads this file's console: a server's log (`undefined`), whoever ran the `command`, or whoever opened the `page`. */
function readerOf(program: AstNode, context: RuleContext): "command" | "page" | undefined {
  if (context.sourceCode.getText().startsWith("#!")) return "command";
  let reader: "command" | "page" | undefined;
  walkAst(program, (node) => {
    if (isClientStatement(node)) reader = "page";
    if (node.type === "MemberExpression") {
      const owner = getIdentifierName(node.object) ?? "";
      if (getMemberPropertyName(node) === "argv" && RUNTIMES.has(owner)) reader = "command";
      if (PAGE_GLOBALS.has(owner) && isAstNode(node.object) && findVariable(node.object, context) === undefined)
        reader ??= "page";
    }
    return reader !== "command";
  });
  return reader;
}

const RUNTIMES = new Set(["Bun", "process"]);
const PAGE_GLOBALS = new Set(["document", "window"]);

/** A page's own failure goes to the browser's console: no server logger runs there. */
const PAGE_METHODS = new Set(["error", "warn"]);

interface StructuredLogsOptions {
  readonly allowConsole?: boolean;
  readonly allowStructuredConsole?: boolean;
  /** Fields that every structured console log writes. */
  readonly requiredFields?: readonly string[];
  /** Fields that every log of an error writes: `logger.error`, `logger.fatal` and a structured `console.error`. */
  readonly requiredOnError?: readonly string[];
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
      missingRequiredField:
        "Structured console log object is missing required field `{{field}}`. Write it in the object: a spread doesn't show that it is there.",
      missingErrorField:
        "This error log is missing required field `{{field}}`. Write it in the call: a spread or a variable from another file doesn't show that it is there, and an error counts as `err` only when it is the first argument.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowConsole: { type: "boolean" },
          allowStructuredConsole: { type: "boolean" },
          requiredFields: { type: "array", items: { type: "string" } },
          requiredOnError: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as StructuredLogsOptions;
    const { allowConsole = false, allowStructuredConsole = false } = options;
    const requiredFields = (options.requiredFields ?? []).filter((field) => field !== "");
    const requiredOnError = (options.requiredOnError ?? []).filter((field) => field !== "");

    let program: AstNode | undefined;
    let reader: ReturnType<typeof readerOf> | "unread" = "unread";

    const checkConsole = (node: AstNode, method: string, args: readonly AstNode[]): void => {
      const fields = args.length === 1 ? unwrapExpression(args[0]) : undefined;
      if (allowStructuredConsole && fields?.type === "ObjectExpression") {
        checkLogObjectForSecrets(context, fields);
        checkRequiredFields(context, fields, args, requiredFields, "missingRequiredField");
        if (method === "error") checkRequiredFields(context, fields, args, requiredOnError, "missingErrorField");
        return;
      }
      if (reader === "unread") reader = program === undefined ? undefined : readerOf(program, context);
      if (reader === "command" || (reader === "page" && PAGE_METHODS.has(method))) return;
      context.report({ node, messageId: "noConsole", data: { method } });
    };

    return {
      Program(node) {
        program = node;
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;

        const method = getMemberPropertyName(callee);
        if (method === undefined) return;

        const args = node.arguments ?? [];

        if (!allowConsole && isGlobalOrBareIdentifier(callee.object, "console") && CONSOLE_METHODS.has(method)) {
          checkConsole(node, method, args);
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

        if (ERROR_METHODS.has(method)) checkRequiredFields(context, node, args, requiredOnError, "missingErrorField");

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
