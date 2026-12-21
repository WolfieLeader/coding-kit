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

  // https://code.claude.com/docs/en/permissions ("Wildcard patterns"): `*` stands in for any
  // text, and a trailing ` *` that is the rule's only wildcard also matches the bare command.
  it.each([
    "terraform apply -auto-approve",
    "terraform -chdir=infra apply",
    "terraform -chdir=infra destroy -auto-approve",
    "kubectl -n prod apply -f app.yaml",
    "kubectl --context prod delete pod api",
    "helm -n prod upgrade --install api ./chart",
    "helm --kube-context prod uninstall api",
  ])("asks before %j", (command) => {
    const asked = template.permissions.ask.some((rule) => {
      const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1];
      if (pattern === undefined) return false;
      const parts = pattern.split("*").map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`));
      const bare = parts.length === 2 && pattern.endsWith(" *");
      return new RegExp(bare ? `^${parts[0]?.slice(0, -1)}(?: .*)?$` : `^${parts.join(".*")}$`).test(command);
    });
    expect(asked).toBe(true);
  });

  it("is what this repository runs", () => {
    const repo = read("../../../.claude/settings.json");
    expect(repo.attribution).toEqual(template.attribution);
    expect(repo.permissions.deny).toEqual(expect.arrayContaining(template.permissions.deny));
    expect(repo.permissions.ask).toEqual(expect.arrayContaining(template.permissions.ask));
  });
});
