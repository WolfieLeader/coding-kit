import {
  type AstNode,
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  type ModuleImportTracker,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const ZLIB_SPECIFIERS = new Set(["node:zlib", "zlib"]);
const FFLATE_SPECIFIERS = new Set(["fflate"]);
const FFLATE_DECOMPRESS_SYNC = new Set(["gunzipSync", "inflateSync", "decompressSync", "unzlibSync"]);
const FFLATE_DECOMPRESS_ASYNC = new Set(["gunzip", "inflate", "decompress", "unzlib"]);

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

// A Connect server reads up to `readMaxBytes` per message, 0xffffffff (~4 GiB) unless set, and
// connectNodeAdapter accepts gzip and brotli by default (@connectrpc/connect 2.4.2
// dist/esm/protocol/limit-io.js:21; @connectrpc/connect-node 2.4.2 dist/esm/connect-node-adapter.js:25-27).
// The express, fastify and Next.js adapters pass their options to createConnectRouter.
const CONNECT_SERVER_MODULES = new Set([
  "@connectrpc/connect",
  "@connectrpc/connect-node",
  "@connectrpc/connect-express",
  "@connectrpc/connect-fastify",
  "@connectrpc/connect-next",
]);
const CONNECT_SERVERS = new Set([
  "createConnectRouter",
  "connectNodeAdapter",
  "expressConnectMiddleware",
  "nextJsApiRouter",
]);

const STREAM_DECOMPRESS_CTORS = new Set([
  "createGunzip",
  "createInflate",
  "createInflateRaw",
  "createUnzip",
  "createBrotliDecompress",
  "createZstdDecompress",
]);

function isNodeStreamBounded(node: AstNode): boolean {
  // Recognize `src.pipe(createGunzip()).pipe(limitBytes)` or `pipeline(src, createGunzip(), limitBytes, dst)`.
  const parent = node.parent;
  if (parent?.type === "CallExpression") {
    const callee = unwrapExpression(parent.callee);
    const fnName = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
    if (fnName === "pipe") {
      const outer = parent.parent;
      if (outer?.type === "MemberExpression" && outer.object === parent && getMemberPropertyName(outer) === "pipe") {
        return true;
      }
    }
    if (fnName === "pipeline" && (parent.arguments?.length ?? 0) >= 3) {
      return true;
    }
  }
  return false;
}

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

function inlineOptionsHasLimit(obj: AstNode, key: string): boolean {
  if (hasSpreadElement(obj)) return true;
  const prop = getObjectProperty(obj, key);
  if (prop === undefined || !isAstNode(prop.value)) return false;
  const val = unwrapExpression(prop.value);
  if (val === undefined || isUndefinedNode(val)) return false;
  if (val.type === "Literal" && val.value === null) return false;
  if (isInfinityExpr(val)) return false;
  return true;
}

function checkOptionsArg(context: RuleContext, arg: AstNode | undefined, key = "maxOutputLength"): boolean {
  const target = resolveConstExpr(arg, context);
  if (target === undefined || isUndefinedNode(target)) return false;
  if (target.type === "ObjectExpression") {
    return inlineOptionsHasLimit(target, key);
  }
  // A non-literal variable (e.g. `ZLIB_LIMITS` parameter) is allowed without type information.
  return true;
}

/** A Connect server entry point and its options, including `server.register(fastifyConnectPlugin, options)`. */
function resolveConnectServer(
  node: AstNode,
  tracker: ModuleImportTracker,
  context: RuleContext,
): { readonly name: string; readonly options: AstNode | undefined } | undefined {
  const call = tracker.resolveCall(node, context);
  if (call !== undefined) {
    return CONNECT_SERVERS.has(call.name) ? { name: call.name, options: call.args[0] } : undefined;
  }
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression" || getMemberPropertyName(callee) !== "register") return undefined;
  const args = node.arguments ?? [];
  if (tracker.resolveCallName(args[0], context) !== "fastifyConnectPlugin") return undefined;
  return { name: "fastifyConnectPlugin", options: args[1] };
}

function checkFflateOptions(context: RuleContext, arg: AstNode | undefined): boolean {
  const target = resolveConstExpr(arg, context);
  if (target === undefined || isUndefinedNode(target)) return false;
  if (target.type === "ObjectExpression") {
    if (hasSpreadElement(target)) return true;
    const outProp = getObjectProperty(target, "out");
    return outProp !== undefined && isAstNode(outProp.value) && !isUndefinedNode(unwrapExpression(outProp.value));
  }
  return true;
}

function isPipedIntoAnotherTransform(node: AstNode): boolean {
  // Recognize `stream.pipeThrough(new DecompressionStream("gzip")).pipeThrough(byteLimitStream)`
  const pipeCall = node.parent;
  if (pipeCall?.type !== "CallExpression") return false;
  const pipeCallee = unwrapExpression(pipeCall.callee);
  if (pipeCallee?.type !== "MemberExpression" || getMemberPropertyName(pipeCallee) !== "pipeThrough") {
    return false;
  }
  const outerMember = pipeCall.parent;
  if (outerMember?.type === "MemberExpression" && outerMember.object === pipeCall) {
    return getMemberPropertyName(outerMember) === "pipeThrough";
  }
  return false;
}

export const boundedDecompress: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an explicit finite `maxOutputLength` option on node:zlib buffer decompression calls, and `readMaxBytes` on Connect servers, to prevent decompression bombs.",
      recommended: true,
    },
    schema: [],
    messages: {
      unboundedDecompress:
        "`{{method}}()` without a finite `maxOutputLength` is vulnerable to decompression bombs. Pass `{ maxOutputLength: ... }`.",
      unboundedFflate:
        "`fflate.{{method}}()` without a pre-allocated `{ out }` buffer cap is vulnerable to decompression bombs. Pass a bounded `{ out: new Uint8Array(MAX_BYTES) }` or use `node:zlib` with `maxOutputLength`.",
      unboundedWebStream:
        "`new DecompressionStream()` has no built-in byte limit and is vulnerable to decompression bombs. Pipe its output immediately through a byte-limiting `TransformStream` (`.pipeThrough(limitBytes(...))`).",
      unboundedConnectServer:
        "`{{method}}` leaves Connect's `readMaxBytes` at ~4 GiB, so one request can make the server buffer a message that large, inflated from gzip or brotli. Pass `readMaxBytes` sized to your largest request.",
      unboundedNodeStream:
        "`{{method}}()` ignores `maxOutputLength` and is vulnerable to decompression bombs. Pipe its output through a byte-limiting `Transform` (`.pipe(limitBytes(...))` or `pipeline(..., limitBytes, ...)`), or use the buffer API with `maxOutputLength`.",
    },
  },
  create(context) {
    const zlibTracker = createModuleImportTracker(ZLIB_SPECIFIERS);
    const fflateTracker = createModuleImportTracker(FFLATE_SPECIFIERS);
    const connectTracker = createModuleImportTracker(CONNECT_SERVER_MODULES);

    return {
      ImportDeclaration(node) {
        zlibTracker.onImportDeclaration(node);
        fflateTracker.onImportDeclaration(node);
        connectTracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        zlibTracker.onImportEqualsDeclaration(node);
        fflateTracker.onImportEqualsDeclaration(node);
        connectTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        zlibTracker.onVariableDeclarator(node);
        fflateTracker.onVariableDeclarator(node);
        connectTracker.onVariableDeclarator(node);
      },
      NewExpression(node) {
        const callee = unwrapExpression(node.callee);
        const ctor =
          callee?.type === "MemberExpression" && getIdentifierName(unwrapExpression(callee.object)) === "globalThis"
            ? getMemberPropertyName(callee)
            : getIdentifierName(callee);
        if (ctor === "DecompressionStream" && !isPipedIntoAnotherTransform(node)) {
          context.report({ node, messageId: "unboundedWebStream" });
        }
      },
      CallExpression(node) {
        const zlibCall = zlibTracker.resolveCall(node, context);
        if (zlibCall !== undefined) {
          const { name: fnName, args } = zlibCall;
          if (BUFFER_DECOMPRESS_SYNC.has(fnName)) {
            if (!checkOptionsArg(context, args[1])) {
              context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
            }
            return;
          }

          if (BUFFER_DECOMPRESS_ASYNC.has(fnName)) {
            if (zlibTracker.isPromisifiedCall(node.callee)) {
              if (!checkOptionsArg(context, args[1])) {
                context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
              }
              return;
            }
            if (args.length < 3 || !checkOptionsArg(context, args[1])) {
              context.report({ node, messageId: "unboundedDecompress", data: { method: fnName } });
            }
            return;
          }

          if (STREAM_DECOMPRESS_CTORS.has(fnName) && !isNodeStreamBounded(node)) {
            context.report({ node, messageId: "unboundedNodeStream", data: { method: fnName } });
          }
          return;
        }

        if (connectTracker.hasImport()) {
          const connectServer = resolveConnectServer(node, connectTracker, context);
          if (connectServer !== undefined) {
            if (!checkOptionsArg(context, connectServer.options, "readMaxBytes")) {
              context.report({ node, messageId: "unboundedConnectServer", data: { method: connectServer.name } });
            }
            return;
          }
        }

        const fflateCall = fflateTracker.resolveCall(node, context);
        if (fflateCall === undefined) return;
        const { name: fflateName, args } = fflateCall;
        if (FFLATE_DECOMPRESS_SYNC.has(fflateName)) {
          if (!checkFflateOptions(context, args[1])) {
            context.report({ node, messageId: "unboundedFflate", data: { method: fflateName } });
          }
          return;
        }
        if (FFLATE_DECOMPRESS_ASYNC.has(fflateName)) {
          if (args.length < 3 || !checkFflateOptions(context, args[1])) {
            context.report({ node, messageId: "unboundedFflate", data: { method: fflateName } });
          }
        }
      },
    };
  },
};
