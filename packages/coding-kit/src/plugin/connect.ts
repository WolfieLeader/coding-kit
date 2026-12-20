import {
  type AstNode,
  getMemberPropertyName,
  type ModuleImportTracker,
  type RuleContext,
  unwrapExpression,
} from "./ast.ts";

// The express, fastify and Next.js adapters pass their options to createConnectRouter
// (@connectrpc/connect 2.4.2 dist/esm/router.d.ts: ConnectRouterOptions).
export const CONNECT_SERVER_MODULES: ReadonlySet<string> = new Set([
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

/** A Connect server entry point and its options, including `server.register(fastifyConnectPlugin, options)`. */
export function resolveConnectServer(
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
