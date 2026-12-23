import {
  findVariable,
  getIdentifierName,
  getStringValue,
  isAllowedRelativePath,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";

interface NoDynamicMemberWriteOptions {
  readonly allowPaths?: readonly string[];
}

/** A variable that holds `{}`, or is typed `Record<string, …>` or `{ [name: string]: … }`: a table, and no page element. */
function isTable(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "Identifier") return false;
  const defined = findVariable(target, context)?.defs?.[0];
  // A caller can pass an element for `el: Record<string, unknown>`.
  if (defined?.node?.type !== "VariableDeclarator") return false;
  const type = defined.name?.typeAnnotation?.typeAnnotation;
  if (type?.type === "TSTypeReference") return getIdentifierName(type.typeName) === "Record";
  if (type?.type === "TSTypeLiteral") return (type.members ?? []).some(({ type: kind }) => kind === "TSIndexSignature");
  return resolveConstExpr(target, context)?.type === "ObjectExpression";
}

/** `/v1/logs?kind=${kind}`: with a character that no property name has, the key is never `innerHTML` or `__proto__`. */
function namesNoProperty(key: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(key, context);
  if (target?.type === "ConditionalExpression" && isAstNode(target.consequent)) {
    return namesNoProperty(target.consequent, context) && namesNoProperty(target.alternate, context);
  }
  if (target?.type === "BinaryExpression" && target.operator === "+") {
    return namesNoProperty(target.left, context) || namesNoProperty(target.right, context);
  }
  const texts = target?.type === "TemplateLiteral" ? target.quasis?.map(({ value }) => value.cooked) : undefined;
  return (texts ?? [getStringValue(target)]).some((text) => /[^\w$]/.test(text ?? ""));
}

/** Text a caller can pick, for an element or an object of unknown kind. For a table, only text from a request. */
function isOpenKey(member: AstNode, context: RuleContext): boolean {
  const key = isAstNode(member.property) ? member.property : undefined;
  if (namesNoProperty(key, context)) return false;
  const origin = originOf(key, context);
  return origin === "request" || (origin === "text" && !isTable(member.object, context));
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
        if (member.computed && isOpenKey(member, context)) {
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
