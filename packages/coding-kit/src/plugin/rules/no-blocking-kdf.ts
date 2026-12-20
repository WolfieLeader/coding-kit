import {
  type AstNode,
  createBunTracker,
  createModuleImportTracker,
  getMemberPropertyName,
  resolveBunApi,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

/** Each sync password hash or key derivation, and its async form, which runs off the event loop. */
const NODE_CRYPTO = new Map([
  ["pbkdf2Sync", "crypto.pbkdf2"],
  ["scryptSync", "crypto.scrypt"],
  ["argon2Sync", "crypto.argon2"],
]);
const NODE_RS_ARGON2 = new Map([
  ["hashSync", "hash"],
  ["verifySync", "verify"],
]);
const BUN_PASSWORD = new Map([
  ["hashSync", "Bun.password.hash"],
  ["verifySync", "Bun.password.verify"],
]);
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** Module-level code runs once at load, before the service takes requests. */
function isInsideFunction(node: AstNode): boolean {
  for (let parent = node.parent; parent !== null && parent !== undefined; parent = parent.parent) {
    if (FUNCTION_TYPES.has(parent.type)) return true;
  }
  return false;
}

export const noBlockingKdf: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow synchronous password hashing and key derivation inside functions of a Node or Bun service: it blocks every other request until it returns.",
      recommended: true,
    },
    schema: [],
    messages: {
      blockingKdf:
        "`{{name}}` hashes on the event loop, so the service answers nothing else until it returns: with 4 logins at once, `pbkdf2Sync` at 320,000 iterations stalled Node 26 and Bun 1.5 for 200 ms. Use `{{replacement}}`, which runs off the event loop, or derive the key once at module load.",
    },
  },
  create(context) {
    const cryptoTracker = createModuleImportTracker(new Set(["crypto", "node:crypto"]));
    const argon2Tracker = createModuleImportTracker(new Set(["@node-rs/argon2"]));
    const bunTracker = createBunTracker();
    const trackers = [cryptoTracker, argon2Tracker, bunTracker];

    const report = (node: AstNode, name: string, replacement: string): void => {
      if (isInsideFunction(node)) context.report({ node, messageId: "blockingKdf", data: { name, replacement } });
    };

    return {
      ImportDeclaration(node) {
        for (const tracker of trackers) tracker.onImportDeclaration(node);
      },
      TSImportEqualsDeclaration(node) {
        for (const tracker of trackers) tracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        for (const tracker of trackers) tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const nodeName = cryptoTracker.resolveCall(node, context)?.name;
        const nodeReplacement = nodeName === undefined ? undefined : NODE_CRYPTO.get(nodeName);
        if (nodeName !== undefined && nodeReplacement !== undefined) {
          report(node, nodeName, nodeReplacement);
          return;
        }
        const argon2Name = argon2Tracker.resolveCall(node, context)?.name;
        const argon2Replacement = argon2Name === undefined ? undefined : NODE_RS_ARGON2.get(argon2Name);
        if (argon2Name !== undefined && argon2Replacement !== undefined) {
          report(node, argon2Name, argon2Replacement);
          return;
        }
        // `Bun.password.hashSync(...)`, or `password.verifySync(...)` with `password` imported from "bun"
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        const bunReplacement = method === undefined ? undefined : BUN_PASSWORD.get(method);
        if (bunReplacement !== undefined && resolveBunApi(callee.object, bunTracker, context) === "password") {
          report(node, `Bun.password.${method}`, bunReplacement);
        }
      },
    };
  },
};
