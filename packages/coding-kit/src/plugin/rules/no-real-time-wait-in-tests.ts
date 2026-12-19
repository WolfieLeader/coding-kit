import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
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
      description: "Disallow real-time timers and sleeps in tests to prevent flakiness and slow suites.",
    },
    messages: {
      realTimeWait:
        "Avoid real-time waits ('{{name}}') in tests, which cause flakiness and slow suites; use fake timers (vi.useFakeTimers()), deterministic condition waits, or Effect TestClock instead.",
    },
    schema: [],
  },
  create(context) {
    const importedTimerFns = new Map<string, string>();
    const importedTimerNamespaces = new Set<string>();

    return {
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
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee === undefined) return;

        // 1. Imported timer functions (`import { setTimeout as delay } from "node:timers/promises"`).
        const bareName = getIdentifierName(callee);
        if (bareName !== undefined) {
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

        // 2. Global `setTimeout`/`setInterval` (or `globalThis|window|self.setTimeout|setInterval`),
        //    skipping lexically shadowed local functions.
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

        // 3. Browser sleep (`page.waitForTimeout(...)`) or namespace-imported `timers.setTimeout(...)`.
        //    Do NOT flag test budget APIs such as Playwright's `test.setTimeout(15_000)` or `socket.setTimeout(...)`.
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
          if (method !== undefined && TIMER_METHODS.has(method)) {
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
