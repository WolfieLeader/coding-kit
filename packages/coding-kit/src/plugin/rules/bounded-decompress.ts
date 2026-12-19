import {
  type AstNode,
  createModuleImportTracker,
  getObjectProperty,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const ZLIB_SPECIFIERS = new Set(["node:zlib", "zlib"]);

/** Synchronous and callback decompression calls: (buf, options?, cb?). */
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

/** Streaming decompression constructors: (options?). */
const STREAM_DECOMPRESS = new Set([
  "createGunzip",
  "createInflate",
  "createInflateRaw",
  "createUnzip",
  "createBrotliDecompress",
  "createZstdDecompress",
]);

function isFunctionNode(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  return target !== undefined && (target.type === "ArrowFunctionExpression" || target.type === "FunctionExpression");
}

function inlineOptionsHasMaxOutputLength(obj: AstNode): boolean {
  if (hasSpreadElement(obj)) return true;
  const prop = getObjectProperty(obj, "maxOutputLength");
  if (prop === undefined || !isAstNode(prop.value)) return false;
  const val = unwrapExpression(prop.value);
  if (val === undefined || isUndefinedNode(val)) return false;
  if (val.type === "Literal" && (val.value === null || val.value === Infinity)) return false;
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
        "Require an explicit `maxOutputLength` option on node:zlib decompression calls to prevent zip/gzip bomb memory exhaustion.",
      recommended: true,
    },
    schema: [],
    messages: {
      unboundedDecompress:
        "`{{method}}()` without `maxOutputLength` is vulnerable to decompression bombs. Pass `{ maxOutputLength: ... }`.",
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
        if (!zlibTracker.hasImport()) return;
        const fnName = zlibTracker.resolveCallName(node.callee);
        if (fnName === undefined) return;
        const args = node.arguments ?? [];

        if (STREAM_DECOMPRESS.has(fnName)) {
          if (!checkOptionsArg(args[0])) {
            context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
          }
          return;
        }

        if (BUFFER_DECOMPRESS_SYNC.has(fnName)) {
          if (!checkOptionsArg(args[1])) {
            context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
          }
          return;
        }

        if (BUFFER_DECOMPRESS_ASYNC.has(fnName)) {
          // Callback signature: `gunzip(buf, cb)` (missing options) or `gunzip(buf, opts, cb)` or promisified `gunzip(buf, opts)`.
          const second = args[1];
          if (second === undefined || isFunctionNode(second) || !checkOptionsArg(second)) {
            context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
          }
        }
      },
    };
  },
};
