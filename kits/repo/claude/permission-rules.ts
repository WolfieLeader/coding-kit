const patterns = new Map<string, RegExp | undefined>();

/**
 * Whether a permission rule such as `Bash(git push *)` matches a command: `*` stands in for any text, and a trailing ` *`
 * that is the rule's only wildcard also matches the bare command. For the tests of `settings.json`.
 * https://code.claude.com/docs/en/permissions ("Wildcard patterns")
 */
export function matches(rule: string, command: string): boolean {
  if (!patterns.has(rule)) patterns.set(rule, patternOf(rule));
  return patterns.get(rule)?.test(command) ?? false;
}

function patternOf(rule: string): RegExp | undefined {
  const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1];
  if (pattern === undefined) return undefined;
  const parts = pattern.split("*").map((part) => RegExp.escape(part));
  const isBare = parts.length === 2 && pattern.endsWith(" *");
  return new RegExp(isBare ? `^${parts[0]?.replace(/(?: |\\x20)$/, "")}(?: .*)?$` : `^${parts.join(".*")}$`, "s");
}
