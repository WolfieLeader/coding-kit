import {
  enclosingFunction,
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
/** Packages whose async forms work on another thread. */
const NATIVE_HASHERS = new Set(["@node-rs/argon2", "@node-rs/bcrypt", "bcrypt"]);
const NATIVE_HASHES = new Map([
  ["compareSync", "compare"],
  ["hashSync", "hash"],
  ["verifySync", "verify"],
]);
/** bcryptjs has no other thread: its async forms stop the service for 100 ms at a time (3.0.2 index.js, MAX_EXECUTION_TIME). */
const BCRYPTJS = new Map([
  ["compareSync", "compare` of `@node-rs/bcrypt"],
  ["hashSync", "hash` of `@node-rs/bcrypt"],
]);
const BUN_PASSWORD = new Map([
  ["hashSync", "Bun.password.hash"],
  ["verifySync", "Bun.password.verify"],
]);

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
    const nativeTracker = createModuleImportTracker(NATIVE_HASHERS);
    const bcryptjsTracker = createModuleImportTracker(new Set(["bcryptjs"]));
    const bunTracker = createBunTracker();
    const trackers = [cryptoTracker, nativeTracker, bcryptjsTracker, bunTracker];
    const packages = [
      [cryptoTracker, NODE_CRYPTO],
      [nativeTracker, NATIVE_HASHES],
      [bcryptjsTracker, BCRYPTJS],
    ] as const;

    const report = (node: AstNode, name: string, replacement: string): void => {
      if (enclosingFunction(node) !== undefined)
        context.report({ node, messageId: "blockingKdf", data: { name, replacement } });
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
        for (const [tracker, replacements] of packages) {
          const name = tracker.resolveCall(node, context)?.name ?? "";
          const replacement = replacements.get(name);
          if (replacement === undefined) continue;
          report(node, name, replacement);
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
