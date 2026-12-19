import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const TIMER_GLOBALS = ["setTimeout", "setInterval"] as const;
const TIMER_MODULES = new Set(["node:timers", "timers", "node:timers/promises", "timers/promises"]);
const TIMER_METHODS = new Set(["setTimeout", "setInterval"]);

export const noRealTimeWaitInTests: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow real-time timers, sleeps, and Playwright `networkidle` waits in tests to prevent flakiness and slow suites.",
    },
    messages: {
      realTimeWait:
        "Avoid real-time waits ('{{name}}') in tests, which cause flakiness and slow suites; use fake timers (vi.useFakeTimers()), deterministic condition waits, or Effect TestClock instead.",
      networkIdle:
        '`waitUntil: "networkidle"` waits for 500ms of network silence rather than a concrete page state and is discouraged by Playwright. Wait for a web-first assertion, `waitForResponse`, or `waitForFunction` instead.',
    },
    schema: [],
  },
  create(context) {
    const importedTimerFns = new Map<string, string>();
    const importedTimerNamespaces = new Set<string>();
    let usesFakeTimers = false;

    return {
      Program(node) {
        const text = context.sourceCode.getText(node);
        if (/\b(?:vi|jest)\.useFakeTimers\s*\(/.test(text)) {
          usesFakeTimers = true;
        }
      },
      ImportDeclaration(node) {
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

        const bareName = getIdentifierName(callee);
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
