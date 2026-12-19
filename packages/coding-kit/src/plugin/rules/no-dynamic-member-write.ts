import {
  isAllowedRelativePath,
  isAstNode,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

interface NoDynamicMemberWriteOptions {
  readonly allowPaths?: readonly string[];
}

function isStaticKey(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Literal") {
    return typeof target.value === "string" || typeof target.value === "number";
  }
  return isStaticString(target);
}

function collectWrittenMembers(rawTarget: AstNode | null | undefined): AstNode[] {
  const target = unwrapExpression(rawTarget);
  if (target === undefined) return [];
  if (target.type === "MemberExpression") return [target];
  if (target.type === "ArrayPattern") {
    return (target.elements ?? []).flatMap((el) => collectWrittenMembers(el));
  }
  if (target.type === "ObjectPattern") {
    return (target.properties ?? []).flatMap((prop) =>
      collectWrittenMembers(
        prop.type === "Property" ? (isAstNode(prop.value) ? prop.value : undefined) : prop.argument,
      ),
    );
  }
  if (target.type === "AssignmentPattern") {
    return collectWrittenMembers(target.left);
  }
  if (target.type === "RestElement") {
    return collectWrittenMembers(target.argument);
  }
  return [];
}

export const noDynamicMemberWrite: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow computed dynamic property writes (`obj[key] = value`) in browser/UI modules so static DOM sink and prototype checks stay sound.",
    },
    messages: {
      dynamicWrite:
        "Avoid computed property assignment with a dynamic key, which can bypass prototype/DOM sink guards (`innerHTML`, `__proto__`). Use a literal property name, `Map`, or `Object.fromEntries`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowPaths: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoDynamicMemberWriteOptions;
    const allowPaths = options.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) {
      return {};
    }

    const reportDynamicTargets = (target: AstNode | null | undefined): void => {
      for (const member of collectWrittenMembers(target)) {
        if (member.computed && !isStaticKey(member.property)) {
          context.report({ node: member, messageId: "dynamicWrite" });
        }
      }
    };

    return {
      AssignmentExpression(node) {
        reportDynamicTargets(node.left);
      },
      UpdateExpression(node) {
        reportDynamicTargets(node.argument);
      },
      ForOfStatement(node) {
        reportDynamicTargets(node.left);
      },
      ForInStatement(node) {
        reportDynamicTargets(node.left);
      },
    };
  },
};
