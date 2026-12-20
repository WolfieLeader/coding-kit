import {
  createBunTracker,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  resolveBunApi,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const TIMER_GLOBALS = ["setTimeout", "setInterval"] as const;
const TIMER_MODULES = new Set(["node:timers", "timers", "node:timers/promises", "timers/promises"]);
const TIMER_METHODS = new Set(["setTimeout", "setInterval"]);
/** Bun's sleeps. On Bun 1.5.0 fake timers drive `Bun.sleep` like setTimeout, but `Bun.sleepSync` blocks for real. */
const BUN_SLEEPS = new Set(["sleep", "sleepSync"]);

export const noRealTimeWaitInTests: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow real-time timers, sleeps, and Playwright `networkidle` waits in tests to prevent flakiness and slow suites.",
    },
    messages: {
      realTimeWait:
        "Avoid real-time waits ('{{name}}') in tests, which cause flakiness and slow suites; use fake timers (`vi.useFakeTimers()`, or `jest.useFakeTimers()` in `bun:test`), deterministic condition waits, or Effect TestClock instead.",
      networkIdle:
        '`waitUntil: "networkidle"` waits for 500ms of network silence rather than a concrete page state and is discouraged by Playwright. Wait for a web-first assertion, `waitForResponse`, or `waitForFunction` instead.',
    },
    schema: [],
  },
  create(context) {
    const importedTimerFns = new Map<string, string>();
    const importedTimerNamespaces = new Set<string>();
    const schedulerWaitAliases = new Set<string>();
    const bunTracker = createBunTracker();
    let usesFakeTimers = false;

    const isUnshadowedScheduler = (node: AstNode | null | undefined): boolean => {
      const target = resolveConstExpr(node, context);
      if (target === undefined || !isGlobalOrBareIdentifier(target, "scheduler")) return false;
      if (target.type === "Identifier" && isShadowedIdentifier(context, target, "scheduler")) {
        return false;
      }
      return true;
    };

    return {
      Program(node) {
        const text = context.sourceCode.getText(node);
        if (/\b(?:vi|jest)\.useFakeTimers\s*\(/.test(text)) {
          usesFakeTimers = true;
        }
      },
      VariableDeclarator(node) {
        bunTracker.onVariableDeclarator(node);
        const init = unwrapExpression(node.init);
        if (init === undefined) return;
        if (node.id?.type === "ObjectPattern" && isUnshadowedScheduler(init)) {
          for (const prop of node.id.properties ?? []) {
            if (prop.type !== "Property") continue;
            if (getPropertyName(prop.key, Boolean(prop.computed)) === "wait" && isAstNode(prop.value)) {
              const alias = getIdentifierName(prop.value);
              if (alias !== undefined) schedulerWaitAliases.add(alias);
            }
          }
          return;
        }
        if (
          init.type === "MemberExpression" &&
          getMemberPropertyName(init) === "wait" &&
          isUnshadowedScheduler(init.object)
        ) {
          const alias = getIdentifierName(node.id);
          if (alias !== undefined) schedulerWaitAliases.add(alias);
        }
      },
      ImportDeclaration(node) {
        bunTracker.onImportDeclaration(node);
        const source = getStringValue(node.source);
        if (source === undefined || !TIMER_MODULES.has(source)) return;
        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          if (local === undefined) continue;
          if (spec.type === "ImportSpecifier") {
            const importedNode = (spec as AstNode & { readonly imported?: AstNode | null }).imported;
            const imported = getIdentifierName(importedNode) ?? getStringValue(importedNode) ?? local;
            if (TIMER_METHODS.has(imported)) {
              importedTimerFns.set(local, imported);
            }
          } else {
            importedTimerNamespaces.add(local);
          }
        }
      },
      Property(node) {
        const key = getPropertyName(node.key, Boolean(node.computed));
        if (key === "waitUntil" && isAstNode(node.value) && getStringValue(node.value) === "networkidle") {
          context.report({ node, messageId: "networkIdle" });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee === undefined) return;

        const bunMethod = resolveBunApi(callee, bunTracker, context);
        if (bunMethod !== undefined && BUN_SLEEPS.has(bunMethod) && (bunMethod === "sleepSync" || !usesFakeTimers)) {
          context.report({ node, messageId: "realTimeWait", data: { name: `Bun.${bunMethod}` } });
          return;
        }

        const bareName = getIdentifierName(callee);
        if (bareName !== undefined && schedulerWaitAliases.has(bareName)) {
          context.report({
            node,
            messageId: "realTimeWait",
            data: { name: "scheduler.wait" },
          });
          return;
        }
        if (!usesFakeTimers && bareName !== undefined) {
          const importedName = importedTimerFns.get(bareName);
          if (importedName !== undefined) {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: importedName },
            });
            return;
          }
        }

        if (!usesFakeTimers) {
          for (const timer of TIMER_GLOBALS) {
            if (isGlobalOrBareIdentifier(callee, timer)) {
              if (callee.type === "Identifier" && isShadowedIdentifier(context, callee, timer)) {
                return;
              }
              context.report({
                node,
                messageId: "realTimeWait",
                data: { name: timer },
              });
              return;
            }
          }
        }

        if (callee.type === "MemberExpression") {
          const method = getMemberPropertyName(callee);
          if (method === "waitForTimeout") {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: method },
            });
            return;
          }
          if (method === "wait" && isUnshadowedScheduler(callee.object)) {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: "scheduler.wait" },
            });
            return;
          }
          if (!usesFakeTimers && method !== undefined && TIMER_METHODS.has(method)) {
            const objName = getIdentifierName(unwrapExpression(callee.object));
            if (objName !== undefined && importedTimerNamespaces.has(objName)) {
              context.report({
                node,
                messageId: "realTimeWait",
                data: { name: method },
              });
            }
          }
        }
      },
    };
  },
};
