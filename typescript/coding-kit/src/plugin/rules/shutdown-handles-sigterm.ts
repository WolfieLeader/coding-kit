import {
  type AstNode,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const LISTENER_METHODS = new Set(["on", "once", "addListener"]);
const EFFECT_RUNNERS = /^run(?:Promise|Sync|Fork|Callback)(?:Exit)?$/;

/** The method name of `Effect.runFork` and the other runners, or `undefined`. */
function effectRunner(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "MemberExpression") return undefined;
  if (getIdentifierName(unwrapExpression(target.object)) !== "Effect") return undefined;
  const name = getMemberPropertyName(target);
  return name !== undefined && EFFECT_RUNNERS.test(name) ? name : undefined;
}

/** `Layer.launch(…)`, directly or through a `const`. */
function isLaunchedLayer(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  return (
    callee?.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(callee.object)) === "Layer" &&
    getMemberPropertyName(callee) === "launch"
  );
}

export const shutdownHandlesSigterm: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require Node.js and Bun services to shut down on SIGTERM: a file that handles SIGINT also handles SIGTERM, and a launched Effect Layer runs under `NodeRuntime.runMain` or `BunRuntime.runMain`.",
      recommended: true,
    },
    schema: [],
    messages: {
      missingSigterm:
        "This file handles `SIGINT` without registering a `SIGTERM` handler. Containers and Kubernetes send `SIGTERM` for graceful shutdown.",
      launchWithoutRunMain:
        "`Effect.{{runner}}` installs no signal handlers, so on `SIGTERM` the process exits without running the Layer's finalizers and the HTTP server never drains. Run it with `NodeRuntime.runMain` or `BunRuntime.runMain`.",
    },
  },
  create(context) {
    const sigintCalls: AstNode[] = [];
    const launches: { readonly node: AstNode; readonly runner: string }[] = [];
    let hasSigterm = false;

    return {
      CallExpression(node) {
        // Effect.runFork(Layer.launch(…)), or Layer.launch(…).pipe(Effect.runFork).
        const direct = effectRunner(node.callee);
        if (direct !== undefined && isLaunchedLayer(node.arguments?.[0], context)) {
          launches.push({ node, runner: direct });
          return;
        }
        const pipe = unwrapExpression(node.callee);
        const piped = effectRunner(node.arguments?.at(-1));
        if (
          piped !== undefined &&
          pipe?.type === "MemberExpression" &&
          getMemberPropertyName(pipe) === "pipe" &&
          isLaunchedLayer(pipe.object, context)
        ) {
          launches.push({ node, runner: piped });
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        if (getIdentifierName(unwrapExpression(callee.object)) !== "process") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined || !LISTENER_METHODS.has(method)) return;

        const signal = getStringValue(node.arguments?.[0]);
        if (signal === "SIGTERM") {
          hasSigterm = true;
        } else if (signal === "SIGINT") {
          sigintCalls.push(node);
        }
      },
      "Program:exit"() {
        // A file with its own SIGTERM listener can interrupt the launched fiber itself.
        if (hasSigterm) return;
        for (const { node, runner } of launches) {
          context.report({ node, messageId: "launchWithoutRunMain", data: { runner } });
        }
        for (const call of sigintCalls) {
          context.report({ node: call, messageId: "missingSigterm" });
        }
      },
    };
  },
};
