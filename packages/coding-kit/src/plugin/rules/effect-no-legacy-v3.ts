import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  unwrapExpression,
  type RuleModule,
} from "../ast.ts";

const EFFECT_MODULES = new Set(["effect", "effect/Context", "effect/Cause", "effect/Effect", "effect/ServiceMap"]);

export const effectNoLegacyV3: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow removed Effect v3 and reverted-beta APIs (`ServiceMap.Service`, `Context.Tag`, `Context.GenericTag`, `Effect.Tag`, `Cause.failureOption`, `Effect.catchAll`) in Effect v4 codebases.",
    },
    messages: {
      staleServiceMap:
        '`ServiceMap` was reverted to `Context` in Effect 4.0 stable. Use `Context.Service<Self, Shape>()("id")` instead.',
      staleTag: '`{{old}}` was replaced in Effect v4. Use `Context.Service<Self, Shape>()("id")` instead.',
      staleMethod: "`{{old}}` was renamed in Effect v4. Use `{{replacement}}` instead.",
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(EFFECT_MODULES);
    let hasEffectImport = false;

    const canonicalEffectObject = (localName: string): string => {
      const imported = tracker.named.get(localName);
      if (imported !== undefined) return imported;
      return localName;
    };

    return {
      ImportDeclaration(node) {
        const mod = getStringValue(node.source);
        if (mod !== undefined && (mod === "effect" || mod.startsWith("effect/"))) {
          hasEffectImport = true;
        }
        tracker.onImportDeclaration(node);

        if (mod === "effect/ServiceMap") {
          context.report({ node: node.source ?? node, messageId: "staleServiceMap" });
          return;
        }
        if (mod === "effect") {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "ServiceMap") {
              context.report({ node: spec, messageId: "staleServiceMap" });
            }
          }
        }
      },
      MemberExpression(node) {
        if (!hasEffectImport) return;
        const rawObjName = getIdentifierName(unwrapExpression(node.object));
        const prop = getMemberPropertyName(node);
        if (rawObjName === undefined || prop === undefined) return;
        const objName = canonicalEffectObject(rawObjName);

        if (objName === "ServiceMap" && prop === "Service") {
          context.report({ node, messageId: "staleServiceMap" });
        } else if (objName === "Context" && (prop === "Tag" || prop === "GenericTag")) {
          context.report({ node, messageId: "staleTag", data: { old: `Context.${prop}` } });
        } else if (objName === "Effect" && prop === "Tag") {
          context.report({ node, messageId: "staleTag", data: { old: "Effect.Tag" } });
        } else if (objName === "Cause" && prop === "failureOption") {
          context.report({
            node,
            messageId: "staleMethod",
            data: { old: "Cause.failureOption", replacement: "Cause.findErrorOption" },
          });
        } else if (objName === "Effect" && prop === "catchAll") {
          context.report({
            node,
            messageId: "staleMethod",
            data: { old: "Effect.catchAll", replacement: "Effect.catch" },
          });
        }
      },
    };
  },
};
