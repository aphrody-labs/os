// Finding the project a command acts on, from wherever it was run, and waiting on a child process.

import type { ChildProcess } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { constants } from "node:os";
import { dirname, join, resolve } from "node:path";

/**
 * The nearest ancestor of `from` (itself included) that is a Cloudflare OS project: it holds
 * `deployment.jsonc` beside `packages/workshop-backend/`: this repository. Null outside one.
 */
export function findProjectRoot(from: string): string | null {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, "deployment.jsonc")) && isDirectory(join(dir, "packages", "workshop-backend"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Resolves to `child`'s exit code once it exits. This process stays alive until then, so it reports
 * that code, and the child decides how to stop (a subscription drains, then 130). SIGINT and
 * SIGTERM are passed on, so one sent to this process alone reaches the child; Ctrl-C, sent to both,
 * then arrives twice, which stops it once all the same.
 */
export async function exitCodeOf(child: Pick<ChildProcess, "once" | "kill">): Promise<number> {
  const forward = (signal: NodeJS.Signals) => {
    child.kill(signal);
  };
  process.on("SIGINT", forward);
  process.on("SIGTERM", forward);
  try {
    return await new Promise<number>((done, failed) => {
      child.once("error", failed);
      child.once("exit", (code, signal) => done(code ?? (signal ? 128 + constants.signals[signal] : 1)));
    });
  } finally {
    process.off("SIGINT", forward);
    process.off("SIGTERM", forward);
  }
}
