import {
  getBlockStatements,
  getIdentifierName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const USE_SERVER = "use server";
const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** True when the statements open with a `"use server"` directive (a directive prologue holds only string statements). */
function hasUseServerDirective(statements: readonly AstNode[]): boolean {
  for (const statement of statements) {
    const expression = statement.type === "ExpressionStatement" ? statement.expression : undefined;
    if (expression?.type !== "Literal" || typeof expression.value !== "string") return false;
    if (expression.value === USE_SERVER) return true;
  }
  return false;
}

/** The type written on a parameter, through defaults and rest elements, or undefined when none is written. */
function getParamType(param: AstNode): AstNode | undefined {
  const target = param.type === "AssignmentPattern" ? param.left : param;
  const annotation =
    target?.typeAnnotation ?? (target?.type === "RestElement" ? target.argument?.typeAnnotation : undefined);
  return isAstNode(annotation?.typeAnnotation) ? annotation.typeAnnotation : undefined;
}

/** `unknown`, `FormData`, `unknown[]`, or a union of those with `undefined` or `null`. */
function isUntrustedType(type: AstNode | null | undefined): boolean {
  switch (type?.type) {
    case "TSUnknownKeyword":
    case "TSUndefinedKeyword":
    case "TSNullKeyword":
      return true;
    case "TSTypeReference":
      return getIdentifierName(type.typeName) === "FormData" && !isAstNode(type.typeArguments);
    case "TSArrayType":
      return type.elementType?.type === "TSUnknownKeyword";
    case "TSTypeOperator":
      return isUntrustedType(type.typeAnnotation);
    case "TSUnionType":
      return (type.types ?? []).every((member) => isUntrustedType(member));
    default:
      return false;
  }
}

export const serverActionUnknownInput: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Require the parameters of a Server Action (a `"use server"` function) to be typed `unknown` or `FormData`, since any client can send it any value.',
    },
    messages: {
      typedInput:
        "A Server Action is a public POST endpoint: any client can send any value as this argument, whatever its type says. Type it `unknown` (or `FormData`) and parse it with the package's schema before use.",
    },
    schema: [],
  },
  create(context) {
    let fileIsServer = false;
    const checked = new Set<AstNode>();

    const checkAction = (fn: AstNode | null | undefined): void => {
      const target = unwrapExpression(fn);
      if (target === undefined || !FUNCTION_TYPES.has(target.type) || checked.has(target)) return;
      checked.add(target);
      for (const param of target.params ?? []) {
        const type = getParamType(param);
        if (type !== undefined && !isUntrustedType(type)) {
          context.report({ node: param, messageId: "typedInput" });
        }
      }
    };

    const checkInline = (fn: AstNode): void => {
      if (
        isAstNode(fn.body) &&
        fn.body.type === "BlockStatement" &&
        hasUseServerDirective(getBlockStatements(fn.body))
      ) {
        checkAction(fn);
      }
    };

    return {
      Program(node) {
        fileIsServer = hasUseServerDirective(getBlockStatements(node));
      },
      ExportNamedDeclaration(node) {
        if (!fileIsServer) return;
        const declaration = node.declaration;
        if (declaration?.type === "VariableDeclaration") {
          for (const declarator of declaration.declarations ?? []) checkAction(declarator.init);
          return;
        }
        checkAction(declaration);
      },
      ExportDefaultDeclaration(node) {
        if (fileIsServer) checkAction(node.declaration);
      },
      FunctionDeclaration: checkInline,
      FunctionExpression: checkInline,
      ArrowFunctionExpression: checkInline,
    };
  },
};
