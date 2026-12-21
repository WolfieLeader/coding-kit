import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Settings {
  readonly attribution: {
    readonly commit: string;
    readonly pr: string;
    readonly sessionUrl: boolean;
  };
  readonly permissions: { readonly deny: string[]; readonly ask: string[] };
}

function read(path: string): Settings {
  const settings: Settings = JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  return settings;
}

const template = read("./settings.json");

describe("Claude Code settings template", () => {
  it("leaves the commit and pull request attribution empty", () => {
    expect(template.attribution).toEqual({ commit: "", pr: "", sessionUrl: false });
  });

  it("lists each Read exception after a relative rule it can carve from", () => {
    // A `!` rule reads its pattern as relative and carves only from relative rules listed
    // before it: https://code.claude.com/docs/en/permissions ("Special characters and `!` negation").
    const reads = template.permissions.deny.filter((rule) => rule.startsWith("Read("));
    for (const [index, rule] of reads.entries()) {
      if (!rule.startsWith("Read(!")) continue;
      expect(rule).not.toMatch(/^Read\(!(?:\/|~)/);
      expect(reads.slice(0, index).some((before) => !/^Read\((?:!|\/|~)/.test(before))).toBe(true);
    }
  });

  it("is what this repository runs", () => {
    const repo = read("../../.claude/settings.json");
    expect(repo.attribution).toEqual(template.attribution);
    expect(repo.permissions.deny).toEqual(expect.arrayContaining(template.permissions.deny));
    expect(repo.permissions.ask).toEqual(expect.arrayContaining(template.permissions.ask));
  });
});
