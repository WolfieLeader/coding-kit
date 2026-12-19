import {
  type AstNode,
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const ZLIB_SPECIFIERS = new Set(["node:zlib", "zlib"]);

/**
 * Convenience buffer decompression methods where Node.js enforces `maxOutputLength`
 * (see `@types/node/zlib.d.ts`: streaming constructors like `createGunzip` ignore
 * `maxOutputLength` and require a byte-counting Transform / abort guard instead).
 */
const BUFFER_DECOMPRESS_SYNC = new Set([
  "gunzipSync",
  "inflateSync",
  "inflateRawSync",
  "unzipSync",
  "brotliDecompressSync",
  "zstdDecompressSync",
]);

const BUFFER_DECOMPRESS_ASYNC = new Set([
  "gunzip",
  "inflate",
  "inflateRaw",
  "unzip",
  "brotliDecompress",
  "zstdDecompress",
]);

function isInfinityExpr(node: AstNode): boolean {
  if (getIdentifierName(node) === "Infinity") return true;
  if (
    node.type === "UnaryExpression" &&
    node.operator === "+" &&
    getIdentifierName(unwrapExpression(node.argument)) === "Infinity"
  ) {
    return true;
  }
  if (
    node.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(node.object)) === "Number" &&
    getMemberPropertyName(node) === "POSITIVE_INFINITY"
  ) {
    return true;
  }
  return false;
}

function inlineOptionsHasMaxOutputLength(obj: AstNode): boolean {
  if (hasSpreadElement(obj)) return true;
  const prop = getObjectProperty(obj, "maxOutputLength");
  if (prop === undefined || !isAstNode(prop.value)) return false;
  const val = unwrapExpression(prop.value);
  if (val === undefined || isUndefinedNode(val)) return false;
  if (val.type === "Literal" && val.value === null) return false;
  if (isInfinityExpr(val)) return false;
  return true;
}

function checkOptionsArg(arg: AstNode | undefined): boolean {
  const target = unwrapExpression(arg);
  if (target === undefined || isUndefinedNode(target)) return false;
  if (target.type === "ObjectExpression") {
    return inlineOptionsHasMaxOutputLength(target);
  }
  // A non-literal variable (e.g. `ZLIB_LIMITS`) is allowed without type information.
  return true;
}

export const boundedDecompress: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an explicit finite `maxOutputLength` option on node:zlib buffer decompression calls to prevent decompression bombs.",
      recommended: true,
    },
    schema: [],
    messages: {
      unboundedDecompress:
        "`{{method}}()` without a finite `maxOutputLength` is vulnerable to decompression bombs. Pass `{ maxOutputLength: ... }`.",
    },
  },
  create(context) {
    const zlibTracker = createModuleImportTracker(ZLIB_SPECIFIERS);

    return {
      ImportDeclaration(node) {
        zlibTracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        zlibTracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const fnName = zlibTracker.resolveCallName(node.callee, context);
        if (fnName === undefined) return;
        const args = node.arguments ?? [];

        if (BUFFER_DECOMPRESS_SYNC.has(fnName)) {
          if (!checkOptionsArg(args[1])) {
            context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
          }
          return;
        }

        if (BUFFER_DECOMPRESS_ASYNC.has(fnName)) {
          if (zlibTracker.isPromisifiedCall(node.callee)) {
            // Promisified signature: `gunzipAsync(buf, opts)`
            if (!checkOptionsArg(args[1])) {
              context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
            }
            return;
          }
          // Callback signature: 2 args `gunzip(buf, cb)` always omits options; 3 args `gunzip(buf, opts, cb)` passes options at index 1.
          if (args.length < 3 || !checkOptionsArg(args[1])) {
            context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
          }
        }
      },
    };
  },
};
