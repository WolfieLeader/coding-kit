import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isGlobalOrBareIdentifier,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const CONSOLE_METHODS = new Set(["log", "info", "warn", "error", "debug"]);
const LOGGER_METHODS = new Set(["trace", "debug", "info", "warn", "error", "fatal"]);
const EFFECT_LOG_METHODS = new Set(["log", "logTrace", "logDebug", "logInfo", "logWarning", "logError", "logFatal"]);

const LOGGER_RECEIVER_PATTERN = /^(?:logger|log|pino|consola)$|(?:Logger|Log)$/;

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
    },
    schema: [
      {
        type: "object",
        properties: {
          allowConsole: { type: "boolean" },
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

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;

        const method = getMemberPropertyName(callee);
        if (method === undefined) return;

        if (!allowConsole && isGlobalOrBareIdentifier(callee.object, "console") && CONSOLE_METHODS.has(method)) {
          context.report({ node, messageId: "noConsole", data: { method } });
          return;
        }

        const args = node.arguments ?? [];
        if (args.length === 0) return;

        if (getIdentifierName(unwrapExpression(callee.object)) === "Effect" && EFFECT_LOG_METHODS.has(method)) {
          const first = args[0];
          if (first !== undefined && isInterpolatedOrConcatenatedMessage(first)) {
            context.report({ node: first, messageId: "interpolatedLog" });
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
          const second = args[1];
          if (second !== undefined && isInterpolatedOrConcatenatedMessage(second)) {
            context.report({ node: second, messageId: "interpolatedLog" });
          }
        }
      },
    };
  },
};
