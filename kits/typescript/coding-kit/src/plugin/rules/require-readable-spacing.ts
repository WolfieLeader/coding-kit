import { asNodeList, type AstComment, type AstNode, type RuleContext, type RuleModule } from "../ast.ts";

const DECLARATION_BLOCK_TYPES = new Set([
  "FunctionDeclaration",
  "ClassDeclaration",
  "TSInterfaceDeclaration",
  "TSEnumDeclaration",
]);

function unwrapExported(node: AstNode): AstNode {
  if (
    (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") &&
    node.declaration !== null &&
    node.declaration !== undefined
  ) {
    return node.declaration;
  }
  return node;
}

function lineSpan(node: AstNode): number {
  const start = node.loc?.start.line;
  const end = node.loc?.end.line;
  if (start === undefined || end === undefined) return 1;
  return end - start + 1;
}

function isTopLevelMajorNode(node: AstNode): boolean {
  const inner = unwrapExported(node);
  const span = lineSpan(node);

  if (DECLARATION_BLOCK_TYPES.has(inner.type)) {
    return span >= 2;
  }
  if (inner.type === "VariableDeclaration" || inner.type === "TSTypeAliasDeclaration") {
    return span >= 6;
  }
  return false;
}

function isNestedMajorNode(node: AstNode): boolean {
  const span = lineSpan(node);
  return (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") && span >= 2;
}

function isImportLike(node: AstNode): boolean {
  return node.type === "ImportDeclaration" || node.type === "TSImportEqualsDeclaration";
}

function isDirectiveStatement(node: AstNode): boolean {
  if (node.type !== "ExpressionStatement") return false;
  const expr = node.expression;
  return expr?.type === "Literal" && typeof expr.value === "string";
}

function findLineStartOffset(text: string, offset: number): number {
  let i = offset;
  while (i > 0 && text[i - 1] !== "\n") {
    i -= 1;
  }
  return i;
}

function findFirstLeadingComment(
  comments: readonly AstComment[],
  prevEndOffset: number,
  prevEndLine: number,
  nextStartOffset: number,
): AstComment | undefined {
  for (const comment of comments) {
    if (comment.range[0] < prevEndOffset) continue;
    if (comment.range[1] > nextStartOffset) break;
    if ((comment.loc?.start.line ?? 0) > prevEndLine) {
      return comment;
    }
  }
  return undefined;
}

function checkStatementList(
  context: RuleContext,
  statements: readonly AstNode[],
  comments: readonly AstComment[],
  fullText: string,
  topLevel: boolean,
): void {
  if (statements.length < 2) return;

  for (let i = 0; i < statements.length - 1; i += 1) {
    const prev = statements[i];
    const next = statements[i + 1];
    if (prev === undefined || next === undefined) continue;
    if (isDirectiveStatement(prev)) continue;

    const prevEndLine = prev.loc?.end.line;
    const rawNextStartLine = next.loc?.start.line;
    if (prevEndLine === undefined || rawNextStartLine === undefined) continue;
    if (prevEndLine === rawNextStartLine) continue;

    const prevInner = unwrapExported(prev);
    const nextInner = unwrapExported(next);
    // Keep TypeScript function overload signatures attached directly to their implementation.
    if (
      prevInner.type === "TSDeclareFunction" &&
      (nextInner.type === "TSDeclareFunction" || nextInner.type === "FunctionDeclaration")
    ) {
      continue;
    }

    const needsBlankAfterImport = topLevel && isImportLike(prev) && !isImportLike(next);
    const isMajor = topLevel ? isTopLevelMajorNode : isNestedMajorNode;
    const needsBlankAroundMajor = !isImportLike(prev) && !isImportLike(next) && (isMajor(prev) || isMajor(next));

    if (!needsBlankAfterImport && !needsBlankAroundMajor) continue;

    const leadingComment = findFirstLeadingComment(comments, prev.range[1], prevEndLine, next.range[0]);
    const effectiveNextStartLine = leadingComment?.loc?.start.line ?? rawNextStartLine;
    if (effectiveNextStartLine - prevEndLine >= 2) continue;

    const anchorOffset = leadingComment?.range[0] ?? next.range[0];
    const lineStart = findLineStartOffset(fullText, anchorOffset);
    const eol = fullText.includes("\r\n") ? "\r\n" : "\n";

    context.report({
      node: next,
      messageId: needsBlankAfterImport ? "afterImports" : "aroundBlock",
      fix: (fixer) =>
        fixer.insertTextBeforeRange !== undefined
          ? fixer.insertTextBeforeRange([lineStart, lineStart], eol)
          : fixer.replaceText(next, `${eol}${context.sourceCode.getText(next)}`),
    });
  }
}

export const requireReadableSpacing: RuleModule = {
  meta: {
    type: "layout",
    fixable: "whitespace",
    docs: {
      description:
        "Require blank lines after imports and around major declarations (functions, classes, interfaces, enums, large multiline constants/types) while keeping related single-line declarations and function-body statements tightly grouped.",
    },
    messages: {
      afterImports: "Add a blank line after the import block to separate imports from module code.",
      aroundBlock:
        "Add a blank line around major declarations (functions, classes, interfaces, enums, or large multiline blocks) so distinct concepts stand apart while related constants stay grouped.",
    },
    schema: [],
  },
  create(context) {
    if (/\.d\.[cm]?ts$/i.test(context.filename ?? "")) {
      return {};
    }
    const fullText = context.sourceCode.text ?? context.sourceCode.getText();
    const comments = context.sourceCode.getAllComments?.() ?? [];

    return {
      Program(node) {
        checkStatementList(context, asNodeList(node.body), comments, fullText, true);
      },
      BlockStatement(node) {
        checkStatementList(context, asNodeList(node.body), comments, fullText, false);
      },
      TSModuleBlock(node) {
        checkStatementList(context, asNodeList(node.body), comments, fullText, true);
      },
    };
  },
};
