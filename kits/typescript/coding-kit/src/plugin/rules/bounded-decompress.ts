import {
  type AstNode,
  createBunTracker,
  createModuleImportTracker,
  findVariable,
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getRootIdentifierName,
  hasSpreadElement,
  isAstNode,
  isUndefinedNode,
  nameOf,
  resolveBunApi,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
  someNode,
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

/** Node's own classes behind `createGunzip()` and the others: `new zlib.Gunzip()`. */
const STREAM_CLASSES = new Set(["BrotliDecompress", "Gunzip", "Inflate", "InflateRaw", "Unzip", "ZstdDecompress"]);
/** They give each piece to a function, and stop when that throws. */
const FFLATE_CLASSES = new Set(["Decompress", "Gunzip", "Inflate", "Unzlib"]);
/** They have no option for the size (bun-types 1.3 `bun.d.ts`). */
const BUN_DECOMPRESS = new Set(["gunzipSync", "inflateSync", "zstdDecompress", "zstdDecompressSync"]);
/** Steps of a pipe that let every byte through. */
const LIMITS_NOTHING = new Set(["CompressionStream", "TextDecoderStream", "TextEncoderStream"]);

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

/** `new Gunzip((chunk) => { if ((size += chunk.length) > MAX) throw … })`, and the same in `gunzip.ondata = …`. */
function countsPieces(node: AstNode, context: RuleContext): boolean {
  const holder = node.parent?.type === "VariableDeclarator" ? node.parent.id : undefined;
  const uses = holder == null ? [] : (findVariable(holder, context)?.references ?? []);
  const later = uses.map(({ identifier: { parent } }) =>
    getMemberPropertyName(parent) === "ondata" && parent?.parent?.type === "AssignmentExpression"
      ? parent.parent.right
      : undefined,
  );
  const given = [...(node.arguments ?? []), ...later].filter((part) => part != null);
  const takers = given.filter((part) => resolveConstExpr(part, context)?.type !== "ObjectExpression");
  const functions = takers.map((part) => functionOf(part, context));
  // Another file has the function.
  if (functions.some((fn) => fn === undefined)) return true;
  return functions.some((fn) =>
    someNode([fn], ({ type, operator }) => type === "ThrowStatement" || /^[<>]=?$/.test(operator ?? "")),
  );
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
  if (outerMember?.type !== "MemberExpression" || outerMember.object !== pipeCall) return false;
  if (getMemberPropertyName(outerMember) !== "pipeThrough") return false;
  const next = unwrapExpression(outerMember.parent?.arguments?.[0]);
  const isOpen = next?.type === "NewExpression" && LIMITS_NOTHING.has(getIdentifierName(next.callee) ?? "");
  return !isOpen || isPipedIntoAnotherTransform(next);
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
      unboundedFflateStream:
        "`new {{method}}()` of `fflate` gives you every byte that comes out, however many, and is vulnerable to decompression bombs. Count them in its function, and throw past your limit.",
      unboundedBun:
        "`Bun.{{method}}()` has no limit for what comes out, and is vulnerable to decompression bombs. Use the one of `node:zlib` with `{ maxOutputLength: ... }`, which Bun has too.",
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
    const bunTracker = createBunTracker();

    const reportBunCall = (node: AstNode): boolean => {
      const method = resolveBunApi(node.callee, bunTracker, context) ?? "";
      if (!BUN_DECOMPRESS.has(method)) return false;
      const [bytes] = node.arguments ?? [];
      if (bytes === undefined || originOf(bytes, context, "written") !== "fixed") {
        context.report({ node, messageId: "unboundedBun", data: { method } });
      }
      return true;
    };

    return {
      ImportDeclaration(node) {
        zlibTracker.onImportDeclaration(node);
        fflateTracker.onImportDeclaration(node);
        connectTracker.onImportDeclaration(node);
        bunTracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        zlibTracker.onImportEqualsDeclaration(node);
        fflateTracker.onImportEqualsDeclaration(node);
        connectTracker.onImportEqualsDeclaration(node);
        bunTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        zlibTracker.onVariableDeclarator(node);
        fflateTracker.onVariableDeclarator(node);
        connectTracker.onVariableDeclarator(node);
        bunTracker.onVariableDeclarator(node);
      },
      NewExpression(node) {
        const callee = unwrapExpression(node.callee);
        const nodeClass = zlibTracker.resolveCallName(callee, context) ?? "";
        if (STREAM_CLASSES.has(nodeClass) && !isNodeStreamBounded(node, context)) {
          context.report({ node, messageId: "unboundedNodeStream", data: { method: `new ${nodeClass}` } });
        }
        const fflateClass = fflateTracker.resolveCallName(callee, context) ?? "";
        if (FFLATE_CLASSES.has(fflateClass) && !countsPieces(node, context)) {
          context.report({ node, messageId: "unboundedFflateStream", data: { method: fflateClass } });
        }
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

        if (reportBunCall(node)) return;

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
