import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { AppError } from "./errors.ts";

function hasCode(error: unknown, ...codes: readonly string[]): boolean {
  return error instanceof Error && "code" in error && codes.includes(String(error.code));
}

function isMissing(error: unknown): boolean {
  return hasCode(error, "ENOENT");
}

/** Where a path really is, links followed. The end of it may not be there yet, as for a file about to be written. */
async function realPlace(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  // A link to nothing is there itself, and a write would go where it leads.
  const isLink = await lstat(path).then(
    () => true,
    (error: unknown) => {
      if (isMissing(error)) return false;
      throw error;
    },
  );
  if (isLink) throw refusal();
  return join(await realPlace(dirname(path)), basename(path));
}

function refusal(): AppError {
  return new AppError({ code: "BAD_REQUEST", message: "A path from a request leads outside its folder" });
}

/** Links that go round, a file where a folder should be, and a name that is too long. */
function isImpossible(error: unknown): boolean {
  return hasCode(error, "ELOOP", "ENOTDIR", "ENAMETOOLONG");
}

/** Compared step by step: `/app/uploads-evil` starts with `/app/uploads` too, and is not in it. */
function isInside(root: string, path: string): boolean {
  const steps = relative(root, path);
  return steps !== "" && steps !== ".." && !steps.startsWith(`..${sep}`) && !isAbsolute(steps);
}

/**
 * The real path of `input` in the folder `root`, for a file that somebody named. A path that leads out throws a 400: with
 * `..`, as an absolute path, through a link, or with a null byte. So does the folder itself, and a path that no file can
 * have.
 *
 * It says where the path leads now. Don't let the same people make links in `root` while you use the answer.
 */
export async function resolveInside(root: string, input: string): Promise<string> {
  const folder = await realpath(root);
  const path = resolve(folder, input);
  // Before the disk is asked, so that an answer never says what is outside.
  if (input.includes("\0") || !isInside(folder, path)) throw refusal();
  const place = await realPlace(path).catch((error: unknown) => {
    if (!isImpossible(error)) throw error;
    throw new AppError({
      code: "BAD_REQUEST",
      message: "A path from a request is one that no file can have",
      cause: error,
    });
  });
  if (!isInside(folder, place)) throw refusal();
  return place;
}
