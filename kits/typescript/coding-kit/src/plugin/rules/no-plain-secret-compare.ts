import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  isNullishOrEmpty,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from "../ast.ts";

const EQUALITY_OPERATORS = new Set(["===", "!==", "==", "!="]);

const SECRET_SINGLE_WORDS = new Set([
  "secret",
  "token",
  "password",
  "passwd",
  "signature",
  "hmac",
  "digest",
  "authorization",
  "bearer",
]);

const SECRET_COMPOUND_PAIRS: readonly (readonly [string, string])[] = [
  ["api", "key"],
  ["auth", "header"],
  ["signing", "key"],
  ["private", "key"],
  ["access", "key"],
];

const EXCLUDED_SUFFIX_WORDS = new Set([
  "tokens",
  "secrets",
  "passwords",
  "signatures",
  "keys",
  "digests",
  "count",
  "length",
  "len",
  "size",
  "limit",
  "max",
  "min",
  "index",
  "idx",
  "type",
  "kind",
  "name",
  "id",
  "label",
  "prefix",
  "suffix",
  "format",
  "source",
  "scope",
  "status",
  "state",
  "path",
  "ref",
  "version",
  "alg",
  "algorithm",
  "policy",
  "field",
  "ttl",
  "expiry",
  "expires",
]);

const NON_SECRET_TOKEN_QUALIFIERS = new Set([
  "page",
  "continuation",
  "cursor",
  "sync",
  "resume",
  "scroll",
  "cancel",
  "cancellation",
  "abort",
  "ast",
  "lex",
  "lexer",
  "syntax",
  "design",
  "color",
  "theme",
  "css",
  "prompt",
  "completion",
  "input",
  "output",
  "max",
  "min",
]);

function splitNameIntoWords(raw: string): string[] {
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/(?<![A-Z])([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  if (spaced.length === 0) return [];
  return spaced.toLowerCase().split(/\s+/);
}

function isExplicitlyNonSecretToken(name: string): boolean {
  const words = splitNameIntoWords(name);
  if (words.length === 0) return false;
  const wordSet = new Set(words);
  if (!wordSet.has("token")) return false;
  return words.some((word) => NON_SECRET_TOKEN_QUALIFIERS.has(word));
}

function isSecretLikeName(name: string): boolean {
  const words = splitNameIntoWords(name);
  if (words.length === 0) return false;

  const last = words[words.length - 1];
  if (last !== undefined && EXCLUDED_SUFFIX_WORDS.has(last)) return false;

  const wordSet = new Set(words);
  if (wordSet.has("token")) {
    for (const word of words) {
      if (NON_SECRET_TOKEN_QUALIFIERS.has(word)) return false;
    }
  }

  for (const word of words) {
    if (SECRET_SINGLE_WORDS.has(word)) return true;
  }

  for (let i = 0; i < words.length - 1; i += 1) {
    const a = words[i];
    const b = words[i + 1];
    for (const [first, second] of SECRET_COMPOUND_PAIRS) {
      if (a === first && b === second) return true;
    }
  }

  return false;
}

/** The value that `Buffer.from(x)` or a `TextEncoder`'s `encode(x)` turns into bytes, so the secret's name shows. */
function bytesSource(node: AstNode | undefined, context: RuleContext): AstNode | undefined {
  if (node?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const method = getMemberPropertyName(callee);
  if (method === "from" && getIdentifierName(unwrapExpression(callee.object)) === "Buffer") return node.arguments?.[0];
  if (method !== "encode") return undefined;
  const encoder = resolveConstExpr(callee.object, context);
  return encoder?.type === "NewExpression" && getIdentifierName(unwrapExpression(encoder.callee)) === "TextEncoder"
    ? node.arguments?.[0]
    : undefined;
}

/** A command-line argument: read from `process.argv`, or tested for a leading dash. Whoever runs the command typed it. */
function isCommandLineArgument(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  const name = getIdentifierName(target);
  if (target === undefined || name === undefined) return false;
  let scope = context.sourceCode.getScope?.(target);
  let variable: ScopeVariable | undefined;
  while (scope !== null && scope !== undefined && variable === undefined) {
    variable = scope.variables.find((candidate) => candidate.name === name);
    scope = scope.upper;
  }
  const init = variable?.defs?.[0]?.node?.init;
  if (isAstNode(init) && /^(?:globalThis\.)?process\.argv\b/.test(context.sourceCode.getText(init))) return true;
  return (variable?.references ?? []).some(({ identifier }) => {
    const member = identifier.parent;
    if (member?.type !== "MemberExpression" || member.object !== identifier) return false;
    const call = member.parent;
    return (
      getMemberPropertyName(member) === "startsWith" &&
      call?.type === "CallExpression" &&
      getStringValue(call.arguments?.[0])?.startsWith("-") === true
    );
  });
}

/** The value behind bytes from `Buffer.from(x)` or `encode(x)`, inline or held in a const. */
function heldBytesSource(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = unwrapExpression(node);
  return bytesSource(getIdentifierName(target) === undefined ? target : resolveConstExpr(target, context), context);
}

/** The value behind `bytes.toString(...)` when the bytes come from `Buffer.from(x)` or `encode(x)`. */
function stringifiedBytesSource(call: AstNode, context: RuleContext): AstNode | undefined {
  const callee = unwrapExpression(call.callee);
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "toString"
    ? heldBytesSource(callee.object, context)
    : undefined;
}

/**
 * Collect the names that say what an operand holds. With `throughBytes` (byte comparisons such as `.equals()`), look
 * through `Buffer.from(x)` and `encode(x)`, also when a const holds them: `const a = Buffer.from(token); a.equals(b)`.
 * Either way, `.toString()` of such bytes names `x`: `Buffer.from(token).toString("hex") === expected`.
 */
function extractComparableNames(
  node: AstNode | null | undefined,
  out: string[],
  context: RuleContext,
  throughBytes = false,
  depth = 0,
): void {
  if (depth > 4) return;
  const target = unwrapExpression(node);
  if (target === undefined) return;
  const ident = getIdentifierName(target);
  if (ident !== undefined) {
    out.push(ident);
    if (throughBytes) {
      const init = resolveConstExpr(target, context);
      const source = init === target ? undefined : bytesSource(init, context);
      if (source !== undefined) extractComparableNames(source, out, context, throughBytes, depth + 1);
    }
    return;
  }
  const source = throughBytes ? bytesSource(target, context) : undefined;
  if (source !== undefined) {
    extractComparableNames(source, out, context, throughBytes, depth + 1);
    return;
  }
  if (target.type === "MemberExpression") {
    const prop = getMemberPropertyName(target);
    if (prop !== undefined) out.push(prop);
    return;
  }
  if (target.type === "TemplateLiteral") {
    for (const q of target.quasis ?? []) {
      const raw = (q.value.cooked ?? q.value.raw).trim();
      if (/\bbearer\b/i.test(raw)) out.push("bearer");
    }
    for (const expr of target.expressions ?? []) {
      extractComparableNames(expr, out, context, throughBytes, depth + 1);
    }
    return;
  }
  if (target.type === "BinaryExpression" && target.operator === "+") {
    extractComparableNames(target.left, out, context, throughBytes, depth + 1);
    extractComparableNames(target.right, out, context, throughBytes, depth + 1);
    return;
  }
  if (target.type === "CallExpression") {
    const bytes = stringifiedBytesSource(target, context);
    if (bytes !== undefined) {
      extractComparableNames(bytes, out, context, true, depth + 1);
      return;
    }
    // e.g. `req.header("Authorization")` or `headers.get("authorization")`
    const firstArgStr = getStringValue(target.arguments?.[0]);
    if (firstArgStr !== undefined && /authorization|api[-_]?key|signature|secret|token/i.test(firstArgStr)) {
      out.push(firstArgStr);
    }
    return;
  }
  const str = getStringValue(target);
  if (str !== undefined && /\bbearer\s/i.test(str)) {
    out.push("bearer");
  }
}

const NON_SECRET_STATUS_LITERALS = new Set([
  "error",
  "failed",
  "success",
  "matched",
  "mismatched",
  "valid",
  "invalid",
  "expired",
  "missing",
  "absent",
  "present",
  "pending",
  "active",
  "inactive",
  "revoked",
  "used",
  "unused",
  "consumed",
  "redeemed",
  "verified",
  "unverified",
  "accepted",
  "rejected",
  "denied",
  "allowed",
  "blocked",
  "unknown",
  "disabled",
  "enabled",
  "skipped",
  "ready",
  "not_found",
  "not-found",
  "rate_limited",
  "rate-limited",
  "unauthorized",
  "forbidden",
]);

interface NoPlainSecretCompareOptions {
  readonly allowLiterals?: readonly string[];
}

function isBenignComparisonOperand(node: AstNode | null | undefined, allowLiterals: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isNullishOrEmpty(target)) return true;
  if (target.type === "Literal" && (typeof target.value === "boolean" || typeof target.value === "number")) {
    return true;
  }
  if (target.type === "UnaryExpression" && target.operator === "typeof") {
    return true;
  }
  const str = getStringValue(target);
  if (str !== undefined) {
    if (NON_SECRET_STATUS_LITERALS.has(str.toLowerCase()) || allowLiterals.has(str)) {
      return true;
    }
  }
  return false;
}

export const noPlainSecretCompare: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow plain equality operators when comparing secrets, tokens, passwords, or signatures.",
    },
    messages: {
      plainCompare:
        "Do not compare secret value '{{name}}' with '{{operator}}', which leaks timing information; compare equal-length buffers with crypto.timingSafeEqual.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowLiterals: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    // A tla-ts model's tokens are counters, and no program runs it.
    if (context.filename?.endsWith(".tla.ts") === true) return {};
    const options = (context.options?.[0] ?? {}) as NoPlainSecretCompareOptions;
    const allowLiterals = new Set<string>(options.allowLiterals ?? []);

    return {
      BinaryExpression(node) {
        if (node.operator === undefined || !EQUALITY_OPERATORS.has(node.operator)) return;
        if (
          isBenignComparisonOperand(node.left, allowLiterals) ||
          isBenignComparisonOperand(node.right, allowLiterals) ||
          isCommandLineArgument(node.left, context) ||
          isCommandLineArgument(node.right, context)
        ) {
          return;
        }

        const leftNames: string[] = [];
        const rightNames: string[] = [];
        extractComparableNames(node.left, leftNames, context);
        extractComparableNames(node.right, rightNames, context);

        if (
          leftNames.some((n) => isExplicitlyNonSecretToken(n)) ||
          rightNames.some((n) => isExplicitlyNonSecretToken(n))
        ) {
          return;
        }

        const secretName = leftNames.find((n) => isSecretLikeName(n)) ?? rightNames.find((n) => isSecretLikeName(n));
        if (secretName !== undefined) {
          context.report({
            node,
            messageId: "plainCompare",
            data: { name: secretName, operator: node.operator },
          });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;
        const args = node.arguments ?? [];

        let leftNode: AstNode | undefined;
        let rightNode: AstNode | undefined;
        let operatorLabel: string | undefined;

        if ((method === "equals" || method === "localeCompare") && args.length >= 1) {
          leftNode = callee.object ?? undefined;
          rightNode = args[0];
          operatorLabel = `.${method}()`;
        } else if (
          method === "compare" &&
          getIdentifierName(unwrapExpression(callee.object)) === "Buffer" &&
          args.length >= 2
        ) {
          leftNode = args[0];
          rightNode = args[1];
          operatorLabel = "Buffer.compare()";
        } else if (method === "compare" && args.length === 1 && heldBytesSource(callee.object, context) !== undefined) {
          // `buf.compare(other)`, on bytes whose source shows, since other APIs have a `compare` method too.
          leftNode = callee.object ?? undefined;
          rightNode = args[0];
          operatorLabel = ".compare()";
        } else {
          return;
        }

        if (isBenignComparisonOperand(leftNode, allowLiterals) || isBenignComparisonOperand(rightNode, allowLiterals)) {
          return;
        }
        const leftNames: string[] = [];
        const rightNames: string[] = [];
        extractComparableNames(leftNode, leftNames, context, true);
        extractComparableNames(rightNode, rightNames, context, true);

        if (
          leftNames.some((n) => isExplicitlyNonSecretToken(n)) ||
          rightNames.some((n) => isExplicitlyNonSecretToken(n))
        ) {
          return;
        }
        const secretName = leftNames.find((n) => isSecretLikeName(n)) ?? rightNames.find((n) => isSecretLikeName(n));
        if (secretName !== undefined) {
          context.report({
            node,
            messageId: "plainCompare",
            data: { name: secretName, operator: operatorLabel },
          });
        }
      },
    };
  },
};
