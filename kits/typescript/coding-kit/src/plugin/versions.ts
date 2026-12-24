import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

type Version = readonly [major: number, minor: number];
type Manifest = Readonly<Record<string, unknown>>;

const DEPENDENCIES = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "catalog"];

const manifests = new Map<string, Manifest | undefined>();

function readManifest(file: string): Manifest | undefined {
  if (!manifests.has(file)) {
    let manifest: Manifest | undefined;
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (typeof parsed === "object" && parsed !== null) manifest = { ...parsed };
    } catch {
      // Most folders have none, and a broken one says nothing about a version.
    }
    manifests.set(file, manifest);
  }
  return manifests.get(file);
}

/** `^4.3.6` is 4.3. `catalog:` and `workspace:*` say nothing here, and a folder further up does. */
function toVersion(range: unknown): Version | undefined {
  const match = typeof range === "string" ? /^[^\d:]*(\d+)(?:\.(\d+))?/.exec(range) : null;
  return match === null ? undefined : [Number(match[1]), Number(match[2] ?? 0)];
}

/** `drizzle-orm: ^0.45.4` in the `catalog:` of a pnpm workspace, in the words of the file: the kit reads no YAML. */
function catalogVersion(folder: string, name: string): Version | undefined {
  const file = join(folder, "pnpm-workspace.yaml");
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, "utf8")
    .split("\n")
    .find((text) => text.trim().replaceAll(/["']/g, "").startsWith(`${name}:`));
  return toVersion(line?.slice(line.indexOf(":", line.indexOf(name)) + 1).replaceAll(/["'\s]/g, ""));
}

function declaredVersion(manifest: Manifest | undefined, name: string): Version | undefined {
  const { workspaces } = manifest ?? {};
  for (const owner of [manifest, workspaces]) {
    if (typeof owner !== "object" || owner === null) continue;
    for (const [group, listed] of Object.entries<unknown>({ ...owner })) {
      if (!DEPENDENCIES.includes(group) || typeof listed !== "object" || listed === null) continue;
      const version = toVersion(Object.entries<unknown>({ ...listed }).find(([key]) => key === name)?.[1]);
      if (version !== undefined) return version;
    }
  }
  return undefined;
}

/**
 * True when the project around `file` has `name` in a version before `since`: the one in `node_modules`, or where nothing
 * is installed the one that a `package.json` asks for. Unknown is not older, since the kit is for the current versions.
 */
export function isOlderThan(file: string | undefined, name: string, since: Version): boolean {
  for (let folder = dirname(file ?? ""), last = ""; folder !== last; last = folder, folder = dirname(folder)) {
    const version =
      toVersion(readManifest(join(folder, "node_modules", name, "package.json"))?.["version"]) ??
      declaredVersion(readManifest(join(folder, "package.json")), name) ??
      catalogVersion(folder, name);
    if (version !== undefined) return version[0] < since[0] || (version[0] === since[0] && version[1] < since[1]);
  }
  return false;
}
