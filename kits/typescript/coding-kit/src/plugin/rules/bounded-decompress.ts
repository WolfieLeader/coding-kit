import {
  type AstNode,
  createModuleImportTracker,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getRootIdentifierName,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";
import { CONNECT_SERVER_MODULES, resolveConnectServer } from "../connect.ts";
import { originOf } from "../origin.ts";

const ZLIB_SPECIFIERS = new Set(["node:zlib", "zlib"]);
const FFLATE_SPECIFIERS = new Set(["fflate"]);
const FFLATE_DECOMPRESS_SYNC = new Set(["gunzipSync", "inflateSync", "decompressSync", "unzlibSync"]);
const FFLATE_DECOMPRESS_ASYNC = new Set(["gunzip", "inflate", "decompress", "unzlib"]);
/**
 * They take no `out`. They make room for the `originalSize` that each file in the archive claims, after `filter` saw it
 * (fflate 0.8.2 esm/browser.js:2625-2665).
 */
const FFLATE_UNZIP = new Set(["unzip", "unzipSync"]);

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

const STREAM_DECOMPRESS_CTORS = new Set([
  "createGunzip",
  "createInflate",
  "createInflateRaw",
  "createUnzip",
  "createBrotliDecompress",
  "createZstdDecompress",
]);

/** An answer or a file takes every byte: `res`, `reply.raw` and `createWriteStream(path)`. */
const TAKES_EVERYTHING = /^(?:createWriteStream|reply|res|response)$/;

/** Whether a step after the unpacking can stop it. An end of the line can't, and neither can `pipeline`'s callback. */
function canLimit(step: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(step, context);
  if (target === undefined) return false;
  if (target.type === "ArrowFunctionExpression") return target.async === true;
  const name = target.type === "CallExpression" ? nameOf(target.callee) : getRootIdentifierName(target);
  return !TAKES_EVERYTHING.test(name ?? "");
}

/** `pipe(limit)` right on this stream. */
function isPipedToLimit(stream: AstNode, context: RuleContext): boolean {
  const member = stream.parent;
  const isPipe = member?.object === stream && getMemberPropertyName(member) === "pipe";
  return isPipe && member.parent?.callee === member && canLimit(member.parent.arguments?.[0], context);
}

/** `src.pipe(gunzip).pipe(limit)`, `gunzip.pipe(limit)` and `pipeline(src, gunzip, limit, dst)`. */
function isLimitedAt(stream: AstNode, context: RuleContext): boolean {
  if (isPipedToLimit(stream, context)) return true;
  const call = stream.parent;
  const steps = call?.type === "CallExpression" ? (call.arguments ?? []) : [];
  const at = steps.indexOf(stream);
  if (call == null || at === -1) return false;
  const name = nameOf(call.callee);
  // `pipe` gives back the stream that it writes to.
  if (name === "pipe") return isPipedToLimit(call, context);
  return name === "pipeline" && steps.slice(at + 1).some((step) => canLimit(step, context));
}

/** Also for a stream with a name: `const gunzip = createGunzip();`. */
function isNodeStreamBounded(node: AstNode, context: RuleContext): boolean {
  const holder = node.parent?.type === "VariableDeclarator" ? node.parent.id : undefined;
  const uses = holder == null ? [] : (findVariable(holder, context)?.references ?? []);
  return isLimitedAt(node, context) || uses.some(({ identifier }) => isLimitedAt(identifier, context));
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

/** `new Blob([bytes])` in `new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))`: what is unpacked. */
function pipedBytes(node: AstNode, context: RuleContext): AstNode | undefined {
  const pipe = node.parent?.type === "CallExpression" ? unwrapExpression(node.parent.callee) : undefined;
  const stream = getMemberPropertyName(pipe) === "pipeThrough" ? resolveConstExpr(pipe?.object, context) : undefined;
  const callee = stream?.type === "CallExpression" ? unwrapExpression(stream.callee) : undefined;
  const blob = getMemberPropertyName(callee) === "stream" ? resolveConstExpr(callee?.object, context) : undefined;
  const isBlob = blob?.type === "NewExpression" && getIdentifierName(unwrapExpression(blob.callee)) === "Blob";
  return isBlob ? blob.arguments?.[0] : undefined;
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
      unboundedUnzip:
        "`fflate.{{method}}()` unpacks every file in the archive, however large, and is vulnerable to decompression bombs. Pass a `filter` that refuses a file by its `originalSize`: `{ filter: (file) => file.originalSize <= MAX_BYTES }`.",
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
          const bytes = pipedBytes(node, context);
          // An asset that ships in the code is as large as it was yesterday.
          if (bytes !== undefined && originOf(bytes, context, "written") === "fixed") return;
          context.report({ node, messageId: "unboundedWebStream" });
        }
      },
      CallExpression(node) {
        const zlibCall = zlibTracker.resolveCall(node, context);
        if (zlibCall !== undefined) {
          const { name: fnName, args } = zlibCall;
          if (args[0] !== undefined && originOf(args[0], context, "written") === "fixed") return;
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

          if (STREAM_DECOMPRESS_CTORS.has(fnName) && !isNodeStreamBounded(node, context)) {
            context.report({ node, messageId: "unboundedNodeStream", data: { method: fnName } });
          }
          return;
        }

        // A Connect server reads up to `readMaxBytes` per message, 0xffffffff (~4 GiB) unless set, and
        // connectNodeAdapter accepts gzip and brotli by default (@connectrpc/connect 2.4.2
        // dist/esm/protocol/limit-io.js:21; @connectrpc/connect-node 2.4.2 dist/esm/connect-node-adapter.js:25-27).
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
        if (FFLATE_UNZIP.has(fflateName)) {
          const hasOptions = fflateName === "unzipSync" || args.length > 2;
          if (!hasOptions || !checkOptionsArg(context, args[1], "filter")) {
            context.report({ node, messageId: "unboundedUnzip", data: { method: fflateName } });
          }
          return;
        }
        if (FFLATE_DECOMPRESS_SYNC.has(fflateName)) {
          if (!checkOptionsArg(context, args[1], "out")) {
            context.report({ node, messageId: "unboundedFflate", data: { method: fflateName } });
          }
          return;
        }
        if (FFLATE_DECOMPRESS_ASYNC.has(fflateName)) {
          if (args.length < 3 || !checkOptionsArg(context, args[1], "out")) {
            context.report({ node, messageId: "unboundedFflate", data: { method: fflateName } });
          }
        }
      },
    };
  },
};
