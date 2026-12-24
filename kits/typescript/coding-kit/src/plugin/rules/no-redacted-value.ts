import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAllowedRelativePath,
  isTransparentWrapper,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DEFAULT_REVEAL_METHODS = ["value", "makeEquivalence"];
const SAFE_REDACTED_MEMBERS = new Set(["make", "isRedacted", "getEquivalence", "unsafeWipe", "wipeUnsafe"]);

const SCHEMA_ENCODE_METHODS = new Set([
  "encode",
  "encodeSync",
  "encodeUnknown",
  "encodeUnknownSync",
  "encodeEffect",
  "encodeUnknownEffect",
  "encodePromise",
  "encodeUnknownPromise",
]);

const REDACTED_SCHEMA_NAMES = new Set(["Redacted", "RedactedFromValue"]);

function referencesRedactedSchema(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
    if (name !== undefined && REDACTED_SCHEMA_NAMES.has(name)) return true;
  }
  return false;
}

interface NoRedactedValueOptions {
  readonly allowPaths?: readonly string[];
  readonly revealMethods?: readonly string[];
}

/** `import type { Redacted }` and `export { type Redacted }`: a type opens nothing. */
function isTypeOnly(node: AstNode): boolean {
  const { exportKind, importKind } = node as AstNode & { readonly exportKind?: string; readonly importKind?: string };
  return exportKind === "type" || importKind === "type";
}

function isTypeOnlyContext(node: AstNode): boolean {
  let cur: AstNode | null | undefined = node.parent;
  while (cur !== null && cur !== undefined) {
    if (
      cur.type === "TSTypeReference" ||
      cur.type === "TSQualifiedName" ||
      cur.type === "TSTypeQuery" ||
      cur.type === "ImportSpecifier" ||
      cur.type === "ImportNamespaceSpecifier" ||
      cur.type === "ImportDefaultSpecifier"
    ) {
      return true;
    }
    if (!isTransparentWrapper(cur)) break;
    cur = cur.parent;
  }
  return false;
}

const KEYED_NAME_PARENTS = new Set([
  "Property",
  "PropertyDefinition",
  "MethodDefinition",
  "AccessorProperty",
  "TSPropertySignature",
  "TSMethodSignature",
]);

// `Config.Redacted`, `{ Redacted: 1 }`, class/type members and enum members named `Redacted`
// are names, not references to the imported alias.
function isNonComputedName(node: AstNode): boolean {
  const parent = node.parent;
  if (parent === null || parent === undefined || parent.computed === true) return false;
  if (parent.type === "MemberExpression") return parent.property === node;
  if (parent.type === "TSEnumMember") return parent.id === node;
  return KEYED_NAME_PARENTS.has(parent.type) && parent.key === node;
}

function walkUpWrappers(node: AstNode): { readonly expr: AstNode; readonly parent: AstNode | null | undefined } {
  let expr: AstNode = node;
  let parent = node.parent;
  while (parent !== null && parent !== undefined && isTransparentWrapper(parent)) {
    expr = parent;
    parent = parent.parent;
  }
  return { expr, parent };
}

export const noRedactedValue: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Restrict `Redacted.value()` and `Redacted.makeEquivalence()` secret unwrapping to configured core/provider boundary modules.",
    },
    messages: {
      reveal:
        "Do not unwrap a `Redacted` secret with `{{name}}` outside an allowlisted outbound adapter (`allowPaths`). Keep secrets wrapped across domain code.",
      whole:
        "Do not re-export or alias the `Redacted` module outside an allowlisted adapter, which can bypass secret-unwrapping checks.",
      dynamic: "Do not dynamically import `effect/Redacted` outside an allowlisted adapter.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowPaths: { type: "array", items: { type: "string" } },
          revealMethods: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoRedactedValueOptions;
    const allowPaths = options.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) {
      return {};
    }
    const revealMethods = new Set<string>(options.revealMethods ?? DEFAULT_REVEAL_METHODS);
    const redactedAliases = new Set<string>();
    const effectNamespaces = new Set<string>();

    const checkRedactedUsage = (node: AstNode, aliasName: string): void => {
      if (isTypeOnlyContext(node)) return;
      const { expr, parent } = walkUpWrappers(node);
      if (parent?.type === "MemberExpression" && parent.object === expr) {
        const prop = getMemberPropertyName(parent);
        if (prop === undefined) {
          context.report({ node: parent, messageId: "whole" });
          return;
        }
        if (revealMethods.has(prop)) {
          context.report({ node: parent, messageId: "reveal", data: { name: `${aliasName}.${prop}` } });
          return;
        }
        if (!SAFE_REDACTED_MEMBERS.has(prop)) {
          context.report({ node: parent, messageId: "whole" });
        }
        return;
      }
      // Default-deny any bare value use (aliasing, reassignment, export, passing to callbacks) outside safe member calls.
      context.report({ node: expr, messageId: "whole" });
    };

    return {
      ImportDeclaration(node) {
        if (isTypeOnly(node)) return;
        const source = getStringValue(node.source);
        if (source !== "effect/Redacted" && source !== "effect") return;

        for (const spec of node.specifiers ?? []) {
          if (isTypeOnly(spec)) continue;
          const local = getIdentifierName(spec.local);
          if (local === undefined) continue;

          if (source === "effect/Redacted") {
            if (spec.type === "ImportSpecifier") {
              const imported = getPropertyName(spec.imported) ?? local;
              if (revealMethods.has(imported)) {
                context.report({ node: spec, messageId: "reveal", data: { name: imported } });
              }
            } else {
              redactedAliases.add(local);
            }
            continue;
          }

          if (spec.type === "ImportNamespaceSpecifier") {
            effectNamespaces.add(local);
          } else if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "Redacted") {
            redactedAliases.add(local);
          }
        }
      },
      ExportAllDeclaration(node) {
        if (getStringValue(node.source) === "effect/Redacted" && !isTypeOnly(node)) {
          context.report({ node, messageId: "whole" });
        }
      },
      ExportNamedDeclaration(node) {
        const source = getStringValue(node.source);
        if (isTypeOnly(node) || (source !== "effect/Redacted" && source !== "effect")) return;
        for (const spec of node.specifiers ?? []) {
          if (isTypeOnly(spec)) continue;
          if (source === "effect/Redacted" || getIdentifierName(spec.local) === "Redacted") {
            context.report({ node: spec, messageId: "whole" });
          }
        }
      },
      ImportExpression(node) {
        const src = getStringValue(node.source);
        if (src === "effect/Redacted" || src === "effect") {
          context.report({ node, messageId: "dynamic" });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (getIdentifierName(callee) === "require") {
          const src = getStringValue(node.arguments?.[0]);
          if (src === "effect/Redacted") {
            context.report({ node, messageId: "dynamic" });
          }
          return;
        }
        if (callee?.type === "MemberExpression") {
          const objName = getIdentifierName(unwrapExpression(callee.object));
          const method = getMemberPropertyName(callee);
          if (
            objName === "Schema" &&
            method !== undefined &&
            SCHEMA_ENCODE_METHODS.has(method) &&
            referencesRedactedSchema(node.arguments?.[0])
          ) {
            context.report({ node, messageId: "reveal", data: { name: `Schema.${method}(Redacted)` } });
          }
        }
      },
      Identifier(node) {
        const name = getIdentifierName(node);
        if (name === undefined) return;
        if (redactedAliases.has(name)) {
          if (isNonComputedName(node)) return;
          checkRedactedUsage(node, name);
          return;
        }
        if (effectNamespaces.has(name)) {
          const { expr, parent } = walkUpWrappers(node);
          if (
            parent?.type === "MemberExpression" &&
            parent.object === expr &&
            getMemberPropertyName(parent) === "Redacted"
          ) {
            checkRedactedUsage(parent, "Redacted");
          }
        }
      },
    };
  },
};
