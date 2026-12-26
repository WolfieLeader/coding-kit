import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

type Violation = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
};

type FrontmatterField = {
  readonly line: number;
  readonly value: string;
};

type ParsedFrontmatter = {
  readonly fields: Map<string, FrontmatterField>;
  readonly bodyStartLine: number;
};

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAME_LEN = 64;
const MAX_DESCRIPTION_LEN = 1024;
const MAX_COMPATIBILITY_LEN = 500;

const LOAD_TIME_SHELL_RE = /!`[^`\n]+`/;
const FLOATING_LATEST_RE = /(?:@|:)latest(?![a-zA-Z0-9_-])/i;
const PIPE_TO_SHELL_RE = /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:env\s+[^\n|]*\s+)?(?:sh|bash|zsh|dash|fish)\b/i;
const REMOTE_INSTRUCTION_PROSE_RE =
  /\b(?:fetch|load|download|read|pull|source|include|follow|execute|eval)\b[^\n]{0,60}\b(?:instructions?|prompts?|rules?|skills?|guidelines?)\b[^\n]{0,60}https?:\/\//i;
const REMOTE_FETCH_CMD_RE = /\b(?:curl|wget)\s+(?:-[a-zA-Z0-9]+\s+)*["']?https?:\/\//i;
const UNRESTRICTED_BASH_TOKEN_RE = /^Bash(?:\(\s*(?:\*(?::\*)?|(?:sh|bash|zsh|dash|fish):\*)\s*\))?$/i;

function parseArgs(argv: readonly string[]): { readonly skillsDir: string; readonly agentsDir: string } {
  let root = process.cwd();
  let skillsDir: string | undefined;
  let agentsDir: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--root" && next) {
      root = path.resolve(next);
      i += 1;
    } else if (arg === "--skills-dir" && next) {
      skillsDir = path.resolve(next);
      i += 1;
    } else if (arg === "--agents-dir" && next) {
      agentsDir = path.resolve(next);
      i += 1;
    } else {
      console.error(
        `Usage: node .github/scripts/check-skills.ts [--root <dir>] [--skills-dir <dir>] [--agents-dir <dir>]`,
      );
      process.exit(2);
    }
  }

  return {
    skillsDir: skillsDir ?? path.join(root, "skills"),
    agentsDir: agentsDir ?? path.join(root, "agents"),
  };
}

function unquoteScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replaceAll('\\"', '"').replaceAll("\\\\", "\\");
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'");
  }
  return trimmed;
}

/** Without its YAML comment. A `#` in quotes, or right after other text, starts none. */
function withoutComment(text: string): string {
  return text.replace(/("(?:[^"\\]|\\.)*"|'[^']*')|(?:^|\s+)#.*$/g, (_, quoted?: string) => quoted ?? "").trim();
}

function parseFrontmatter(lines: readonly string[]): {
  readonly parsed?: ParsedFrontmatter;
  readonly error?: { readonly line: number; readonly message: string };
} {
  if (lines.length === 0 || lines[0]?.trim() !== "---") {
    return { error: { line: 1, message: "missing YAML frontmatter opening '---' on line 1" } };
  }

  let closingIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]?.trim() === "---") {
      closingIndex = i;
      break;
    }
  }
  if (closingIndex === -1) {
    return { error: { line: 1, message: "unterminated YAML frontmatter (missing closing '---')" } };
  }

  const fields = new Map<string, FrontmatterField>();
  let i = 1;
  while (i < closingIndex) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      i += 1;
      continue;
    }

    if (/^\s/.test(line)) {
      return {
        error: { line: i + 1, message: `unexpected indentation in frontmatter: '${trimmed}'` },
      };
    }

    const match = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(line);
    if (!match) {
      return {
        error: { line: i + 1, message: `invalid YAML frontmatter entry: '${trimmed}'` },
      };
    }

    const key = match[1] ?? "";
    const rest = withoutComment(match[2] ?? "");
    const fieldLine = i + 1;

    if (fields.has(key)) {
      return {
        error: { line: fieldLine, message: `duplicate frontmatter key '${key}'` },
      };
    }

    if (rest === "|" || rest === "|-" || rest === ">" || rest === ">-") {
      const blockLines: string[] = [];
      i += 1;
      while (i < closingIndex) {
        const nextLine = lines[i] ?? "";
        if (nextLine.trim().length === 0) {
          blockLines.push("");
          i += 1;
          continue;
        }
        if (!/^\s+/.test(nextLine)) {
          break;
        }
        blockLines.push(nextLine.trim());
        i += 1;
      }
      const joiner = rest.startsWith(">") ? " " : "\n";
      fields.set(key, {
        line: fieldLine,
        value: blockLines.join(joiner).trim(),
      });
      continue;
    }

    if (rest.length === 0) {
      const nested: string[] = [];
      i += 1;
      while (i < closingIndex) {
        const nextLine = lines[i] ?? "";
        if (nextLine.trim().length === 0 || nextLine.trim().startsWith("#")) {
          i += 1;
          continue;
        }
        // YAML lets a list start in the column of its key.
        if (!/^(?:\s|- )/.test(nextLine)) {
          break;
        }
        nested.push(withoutComment(nextLine.trim().replace(/^- +/, "")));
        i += 1;
      }
      fields.set(key, { line: fieldLine, value: nested.join(" ") });
      continue;
    }

    fields.set(key, {
      line: fieldLine,
      value: unquoteScalar(rest),
    });
    i += 1;
  }

  return {
    parsed: {
      fields,
      bodyStartLine: closingIndex + 2,
    },
  };
}

function splitToolList(raw: string): string[] {
  const cleaned = raw.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (cleaned.length === 0) {
    return [];
  }
  const tokens: string[] = [];
  let current = "";
  let depth = 0;

  for (const ch of cleaned) {
    if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (depth === 0 && (ch === "," || /\s/.test(ch))) {
      if (current.trim().length > 0) {
        tokens.push(unquoteScalar(current.trim()));
      }
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) {
    tokens.push(unquoteScalar(current.trim()));
  }
  return tokens;
}

function validateAllowedTools(
  file: string,
  fieldName: string,
  field: FrontmatterField,
  readOnlyOnly: boolean,
  violations: Violation[],
): void {
  const tokens = splitToolList(field.value);
  for (const token of tokens) {
    if (UNRESTRICTED_BASH_TOKEN_RE.test(token)) {
      violations.push({
        file,
        line: field.line,
        rule: "security/unrestricted-bash",
        message: `${fieldName} must not grant unrestricted shell access ('${token}')`,
      });
    } else if (readOnlyOnly && /^(?:Bash\b|Write$|Edit$|MultiEdit$|NotebookEdit$)/i.test(token)) {
      violations.push({
        file,
        line: field.line,
        rule: "agents/read-only-tools",
        message: `reviewer agent ${fieldName} must remain read-only (disallowed tool '${token}')`,
      });
    }
  }
}

function scanSecurityPatterns(file: string, lines: readonly string[], violations: Violation[]): void {
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? "";
    const lineNo = idx + 1;

    if (LOAD_TIME_SHELL_RE.test(line)) {
      violations.push({
        file,
        line: lineNo,
        rule: "security/load-time-shell",
        message: "inline load-time shell command syntax is forbidden",
      });
    }

    if (FLOATING_LATEST_RE.test(line)) {
      violations.push({
        file,
        line: lineNo,
        rule: "security/floating-latest",
        message: "unpinned floating '@latest' or ':latest' reference is forbidden",
      });
    }

    if (PIPE_TO_SHELL_RE.test(line)) {
      violations.push({
        file,
        line: lineNo,
        rule: "security/pipe-to-shell",
        message: "piping curl/wget output into a shell is forbidden",
      });
    }

    if (REMOTE_INSTRUCTION_PROSE_RE.test(line) || REMOTE_FETCH_CMD_RE.test(line)) {
      violations.push({
        file,
        line: lineNo,
        rule: "security/remote-fetch",
        message: "fetching remote instructions or scripts over HTTP(S) at runtime is forbidden",
      });
    }

    const allowedMatch = /^\s*allowed-tools\s*:(.*)$/i.exec(line);
    if (allowedMatch) {
      const tokens = splitToolList(withoutComment(allowedMatch[1] ?? ""));
      for (const token of tokens) {
        if (UNRESTRICTED_BASH_TOKEN_RE.test(token)) {
          violations.push({
            file,
            line: lineNo,
            rule: "security/unrestricted-bash",
            message: `allowed-tools must not grant unrestricted shell access ('${token}')`,
          });
        }
      }
    }
  }
}

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function validateSkillFile(filePath: string, dirName: string, relPath: string, violations: Violation[]): void {
  const raw = readFileSync(filePath, "utf8");
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const { parsed, error } = parseFrontmatter(lines);
  if (error || !parsed) {
    violations.push({
      file: relPath,
      line: error?.line ?? 1,
      rule: "frontmatter/syntax",
      message: error?.message ?? "invalid YAML frontmatter",
    });
    return;
  }

  const { fields, bodyStartLine } = parsed;

  const nameField = fields.get("name");
  if (!nameField || nameField.value.length === 0) {
    violations.push({
      file: relPath,
      line: nameField?.line ?? 1,
      rule: "frontmatter/name",
      message: "missing required frontmatter field 'name'",
    });
  } else {
    if (nameField.value.length > MAX_NAME_LEN) {
      violations.push({
        file: relPath,
        line: nameField.line,
        rule: "frontmatter/name-length",
        message: `skill name '${nameField.value}' exceeds ${MAX_NAME_LEN} characters`,
      });
    }
    if (!NAME_RE.test(nameField.value)) {
      violations.push({
        file: relPath,
        line: nameField.line,
        rule: "frontmatter/name-format",
        message: `skill name '${nameField.value}' must match ${NAME_RE.source}`,
      });
    }
    if (nameField.value !== dirName) {
      violations.push({
        file: relPath,
        line: nameField.line,
        rule: "frontmatter/name-match",
        message: `skill name '${nameField.value}' must match parent directory '${dirName}'`,
      });
    }
  }

  const descField = fields.get("description");
  if (!descField || descField.value.length === 0) {
    violations.push({
      file: relPath,
      line: descField?.line ?? 1,
      rule: "frontmatter/description",
      message: "missing required non-empty frontmatter field 'description'",
    });
  } else if (descField.value.length > MAX_DESCRIPTION_LEN) {
    violations.push({
      file: relPath,
      line: descField.line,
      rule: "frontmatter/description-length",
      message: `skill description length (${descField.value.length}) exceeds ${MAX_DESCRIPTION_LEN} characters`,
    });
  }

  const compatField = fields.get("compatibility");
  if (compatField && (compatField.value.length === 0 || compatField.value.length > MAX_COMPATIBILITY_LEN)) {
    violations.push({
      file: relPath,
      line: compatField.line,
      rule: "frontmatter/compatibility",
      message: `compatibility must be 1..${MAX_COMPATIBILITY_LEN} characters`,
    });
  }

  const hooksField = fields.get("hooks");
  if (hooksField) {
    violations.push({
      file: relPath,
      line: hooksField.line,
      rule: "security/frontmatter-hooks",
      message: "frontmatter 'hooks' are forbidden in skills",
    });
  }

  const allowedTools = fields.get("allowed-tools");
  if (allowedTools) {
    validateAllowedTools(relPath, "allowed-tools", allowedTools, false, violations);
  }

  const body = lines
    .slice(bodyStartLine - 1)
    .join("\n")
    .trim();
  if (body.length === 0) {
    violations.push({
      file: relPath,
      line: bodyStartLine,
      rule: "skill/empty-body",
      message: "SKILL.md body must not be empty",
    });
  }
}

function validateAgentFile(filePath: string, relPath: string, violations: Violation[]): void {
  const raw = readFileSync(filePath, "utf8");
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const { parsed, error } = parseFrontmatter(lines);
  if (error || !parsed) {
    violations.push({
      file: relPath,
      line: error?.line ?? 1,
      rule: "frontmatter/syntax",
      message: error?.message ?? "invalid YAML frontmatter",
    });
    return;
  }

  const expectedName = path.basename(filePath, ".md");
  const { fields, bodyStartLine } = parsed;

  const nameField = fields.get("name");
  if (!nameField || nameField.value.length === 0) {
    violations.push({
      file: relPath,
      line: nameField?.line ?? 1,
      rule: "frontmatter/name",
      message: "missing required frontmatter field 'name'",
    });
  } else {
    if (nameField.value.length > MAX_NAME_LEN || !NAME_RE.test(nameField.value)) {
      violations.push({
        file: relPath,
        line: nameField.line,
        rule: "frontmatter/name-format",
        message: `agent name '${nameField.value}' must match ${NAME_RE.source} and be <= ${MAX_NAME_LEN} chars`,
      });
    }
    if (nameField.value !== expectedName) {
      violations.push({
        file: relPath,
        line: nameField.line,
        rule: "frontmatter/name-match",
        message: `agent name '${nameField.value}' must match filename '${expectedName}'`,
      });
    }
  }

  const descField = fields.get("description");
  if (!descField || descField.value.length === 0) {
    violations.push({
      file: relPath,
      line: descField?.line ?? 1,
      rule: "frontmatter/description",
      message: "missing required non-empty frontmatter field 'description'",
    });
  } else if (descField.value.length > MAX_DESCRIPTION_LEN) {
    violations.push({
      file: relPath,
      line: descField.line,
      rule: "frontmatter/description-length",
      message: `agent description length (${descField.value.length}) exceeds ${MAX_DESCRIPTION_LEN} characters`,
    });
  }

  const hooksField = fields.get("hooks");
  if (hooksField) {
    violations.push({
      file: relPath,
      line: hooksField.line,
      rule: "security/frontmatter-hooks",
      message: "frontmatter 'hooks' are forbidden in agent definitions",
    });
  }

  const toolsField = fields.get("tools");
  if (toolsField) {
    validateAllowedTools(relPath, "tools", toolsField, true, violations);
  }
  const allowedTools = fields.get("allowed-tools");
  if (allowedTools) {
    validateAllowedTools(relPath, "allowed-tools", allowedTools, true, violations);
  }

  const body = lines
    .slice(bodyStartLine - 1)
    .join("\n")
    .trim();
  if (body.length === 0) {
    violations.push({
      file: relPath,
      line: bodyStartLine,
      rule: "agent/empty-body",
      message: "agent prompt body must not be empty",
    });
  }
}

function main(): void {
  const { skillsDir, agentsDir } = parseArgs(process.argv.slice(2));
  const violations: Violation[] = [];
  let skillCount = 0;
  let agentCount = 0;

  const displayPath = (absPath: string): string => {
    const rel = path.relative(process.cwd(), absPath);
    return rel.startsWith("..") ? absPath : rel;
  };

  if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) {
    violations.push({
      file: displayPath(skillsDir),
      line: 1,
      rule: "structure/missing-dir",
      message: "skills directory does not exist",
    });
  } else {
    const entries = readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
      if (!existsSync(skillFile)) {
        violations.push({
          file: displayPath(path.join(skillsDir, entry.name)),
          line: 1,
          rule: "structure/missing-skill-md",
          message: `skill directory '${entry.name}' is missing SKILL.md`,
        });
        continue;
      }
      skillCount += 1;
      validateSkillFile(skillFile, entry.name, displayPath(skillFile), violations);
    }
  }

  if (!existsSync(agentsDir) || !statSync(agentsDir).isDirectory()) {
    violations.push({
      file: displayPath(agentsDir),
      line: 1,
      rule: "structure/missing-dir",
      message: "agents directory does not exist",
    });
  } else {
    const entries = readdirSync(agentsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".md") || entry.name === "README.md") {
        continue;
      }
      const agentFile = path.join(agentsDir, entry.name);
      agentCount += 1;
      validateAgentFile(agentFile, displayPath(agentFile), violations);
    }
  }

  const allFiles = [...walkFiles(skillsDir), ...walkFiles(agentsDir)];
  for (const filePath of allFiles) {
    const raw = readFileSync(filePath, "utf8");
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    scanSecurityPatterns(displayPath(filePath), lines, violations);
  }

  // Deduplicate identical (file, line, rule) entries (e.g. allowed-tools checked both in frontmatter and line scan).
  const seen = new Set<string>();
  const uniqueViolations = violations.filter((v) => {
    const key = `${v.file}:${v.line}:${v.rule}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });

  if (uniqueViolations.length > 0) {
    for (const v of uniqueViolations) {
      console.error(`${v.file}:${v.line}: [${v.rule}] ${v.message}`);
    }
    console.error(`\ncheck-skills: ${uniqueViolations.length} violation(s) found`);
    process.exit(1);
  }

  console.log(`ok: validated ${skillCount} skill(s) and ${agentCount} agent(s) (${allFiles.length} file(s) scanned)`);
}

main();
