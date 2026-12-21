import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

interface RestrictedImportNames {
  readonly name: string;
  readonly importNames: readonly string[];
  readonly message: string;
}

interface NoRestrictedImportNamesOptions {
  readonly paths?: readonly RestrictedImportNames[];
}

/**
 * Some of a module's exports, banned where they are read: a named import or re-export, or a member read or
 * destructured from a namespace or default import. Oxlint's `no-restricted-imports` with `importNames` also rejects
 * every namespace import of the module (`import * as React from "react"`), which this rule allows.
 */
export const noRestrictedImportNames: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow some of a module's exports, imported by name or read through a namespace or default import, while allowing the namespace import itself.",
    },
    messages: {
      restricted: "'{{importName}}' from '{{source}}' is not allowed here. {{message}}",
    },
    schema: [
      {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                importNames: { type: "array", items: { type: "string" } },
                message: { type: "string" },
              },
              required: ["name", "importNames", "message"],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoRestrictedImportNamesOptions;
    // Module, then each banned name with its message.
    const banned = new Map<string, Map<string, string>>();
    for (const entry of options.paths ?? []) {
      const names = banned.get(entry.name) ?? new Map<string, string>();
      for (const importName of entry.importNames) {
        if (!names.has(importName)) names.set(importName, entry.message);
      }
      banned.set(entry.name, names);
    }
    if (banned.size === 0) return {};

    // Local namespace and default bindings of a module with banned names.
    const namespaces = new Map<string, string>();

    const check = (node: AstNode, source: string, importName: string | undefined): void => {
      const message = importName === undefined ? undefined : banned.get(source)?.get(importName);
      if (importName !== undefined && message !== undefined) {
        context.report({ node, messageId: "restricted", data: { importName, source, message } });
      }
    };

    const bannedSource = (node: AstNode): string | undefined => {
      const source = getStringValue(node.source);
      return source !== undefined && banned.has(source) ? source : undefined;
    };

    return {
      ImportDeclaration(node) {
        const source = bannedSource(node);
        if (source === undefined) return;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === "ImportSpecifier") {
            check(spec, source, getPropertyName(spec.imported));
          } else {
            const local = getIdentifierName(spec.local);
            if (local !== undefined) namespaces.set(local, source);
          }
        }
      },
      ExportNamedDeclaration(node) {
        const source = bannedSource(node);
        if (source === undefined) return;
        for (const spec of node.specifiers ?? []) {
          check(spec, source, getPropertyName(spec.local));
        }
      },
      ExportAllDeclaration(node) {
        // `export * as React from "react"` re-exports the namespace, as an import of it would bind it.
        const source = node.exported === null || node.exported === undefined ? bannedSource(node) : undefined;
        if (source === undefined) return;
        for (const importName of banned.get(source)?.keys() ?? []) {
          check(node, source, importName);
        }
      },
      MemberExpression(node) {
        if (namespaces.size === 0) return;
        const name = getIdentifierName(unwrapExpression(node.object));
        const source = name === undefined ? undefined : namespaces.get(name);
        if (source !== undefined) check(node, source, getMemberPropertyName(node));
      },
      VariableDeclarator(node) {
        if (namespaces.size === 0 || node.id?.type !== "ObjectPattern") return;
        const name = getIdentifierName(unwrapExpression(node.init));
        const source = name === undefined ? undefined : namespaces.get(name);
        if (source === undefined) return;
        for (const prop of node.id.properties ?? []) {
          if (prop.type === "Property") check(prop, source, getPropertyName(prop.key, Boolean(prop.computed)));
        }
      },
    };
  },
};
