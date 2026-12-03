// `cf-os update [--to <commit>] [--dry-run]`
//
// This repository is a fork of Cloudflare OS that deploys itself, so "the pin" is HEAD. Updating merges
// upstream's main (or `--to <commit>` on it) into the checkout, never backwards: a target HEAD already
// contains changes nothing. The merge is left uncommitted when git stops on conflicts, with the commands
// that finish it; otherwise git commits it and `.cf-os/update.md` lists what came in for review.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type CommandArgs, type Context } from "../context.ts";
import { defaultSpawn, succeeded, type SpawnTool, type ToolResult } from "../tools.ts";

/** Cloudflare OS itself, which this repository forks. */
export const UPSTREAM = "https://github.com/cloudflare/cloudflare-os";

/** What a merge brought, for review: written beside the project, not committed by this command. */
export const BRIEF = join(".cf-os", "update.md");

export interface UpdateDeps {
  spawn: SpawnTool;
  /** The time the brief is stamped with. */
  now(): Date;
}

function defaultDeps(): UpdateDeps {
  return { spawn: defaultSpawn(), now: () => new Date() };
}

export type PinMove =
  /** Upstream's `to` is merged into HEAD; the brief lists what it brought. */
  | {
    status: "moved"; path: string; from: string; to: string;
    /** Upstream commits the merge brought; null when they could not be counted. */
    commits: number | null;
    /** The brief's path. */
    brief: string;
    /** Whether `bun install` ran after the merge. */
    installed: boolean | null;
    problems: string[];
  }
  /** A dry run: HEAD lacks `to`, and nothing is in the way of merging it. Nothing was changed. */
  | { status: "behind"; path: string; from: string; to: string; commits: number | null }
  /** HEAD is `to` (`past` false) or contains it (`past` true). Nothing was changed. */
  | { status: "current"; path: string; from: string; to: string; past: boolean }
  /** The person at the terminal said no. Nothing was changed; `command` makes the merge. */
  | { status: "declined"; path: string; from: string; to: string; command: string }
  /**
   * Nothing merged, or a merge left `incomplete` (conflicts): `reason` says why, with its fix. `behind`
   * is whether HEAD is known to lack the target; `command` makes the merge once `reason` is dealt with.
   */
  | {
    status: "blocked";
    cause: "checkout" | "target" | "relation" | "floor" | "incomplete";
    reason: string;
    behind: boolean;
    command: string | undefined;
    from: string | undefined;
    to: string | undefined;
  };

const isSha = (value: string) => /^[\da-f]{7,40}$/.test(value);
const moveCommand = (commit: string) => `bun run cf-os update --to ${commit}`;

function git(ctx: Context, deps: UpdateDeps, args: string[]): ToolResult {
  return deps.spawn("git", args, { cwd: ctx.root, capture: true });
}

/** Whether `ancestor` is in HEAD's history; null when git cannot tell (an unknown commit). */
function contains(ctx: Context, deps: UpdateDeps, ancestor: string): boolean | null {
  const result = git(ctx, deps, ["merge-base", "--is-ancestor", ancestor, "HEAD"]);
  return result.status === 0 ? true : result.status === 1 ? false : null;
}

/**
 * Merges upstream's `to` into HEAD unless HEAD already contains it, refusing when an `atLeast` commit
 * would still be missing afterwards. Never moves HEAD backwards, and changes nothing on `dryRun`.
 */
export async function movePin(
  to: string,
  ctx: Context,
  { dryRun = false, atLeast = [] }: { dryRun?: boolean; atLeast?: readonly string[] } = {},
  deps: UpdateDeps = defaultDeps(),
): Promise<PinMove> {
  const blocked = (cause: Extract<PinMove, { status: "blocked" }>["cause"], reason: string, extra: Partial<Extract<PinMove, { status: "blocked" }>> = {}): PinMove =>
    ({ status: "blocked", cause, reason, behind: false, command: undefined, from: undefined, to: undefined, ...extra });
  const sha = to.toLowerCase();
  if (!isSha(sha)) return blocked("target", `${to} is not a commit SHA: seven to 40 hexadecimal characters.`);
  const floors = atLeast.map((floor) => floor.toLowerCase());
  const unreadable = floors.find((floor) => !isSha(floor));
  if (unreadable !== undefined) return blocked("floor", `${unreadable} is not a commit SHA: seven to 40 hexadecimal characters.`);

  const from = git(ctx, deps, ["rev-parse", "HEAD"]).stdout.trim();
  if (!from) return blocked("checkout", "The repository has no commits to update.");
  const fetched = git(ctx, deps, ["fetch", "--quiet", UPSTREAM, "main"]);
  if (!succeeded(fetched)) return blocked("target", `Could not fetch ${UPSTREAM} main: ${fetched.stderr?.trim() || fetched.error?.message}`, { from });
  const full = git(ctx, deps, ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]).stdout.trim();
  if (!full) return blocked("target", `${to} is not a commit upstream's main has.`, { from });

  const missingFloor = (floor: string) => contains(ctx, deps, floor) !== true;
  const inHead = contains(ctx, deps, full);
  if (inHead === null) return blocked("relation", `git could not place ${full} against HEAD.`, { from, to: full });
  if (inHead) {
    const floor = floors.find(missingFloor);
    if (floor) return blocked("floor", `HEAD does not contain ${floor}.`, { from, to: full });
    return { status: "current", path: ".", from, to: full, past: from !== full };
  }

  const count = Number(git(ctx, deps, ["rev-list", "--count", `HEAD..${full}`]).stdout.trim());
  const commits = Number.isFinite(count) ? count : null;
  if (dryRun) return { status: "behind", path: ".", from, to: full, commits };
  const dirty = git(ctx, deps, ["status", "--porcelain", "--untracked-files=no"]).stdout.trim();
  if (dirty) return blocked("checkout", "Uncommitted changes are in the way of the merge: commit or stash them first.", { behind: true, command: moveCommand(full), from, to: full });
  if (ctx.prompter && !await ctx.prompter.confirm(`Merge ${commits ?? "the"} upstream commit(s) up to ${full.slice(0, 12)}?`, true)) {
    return { status: "declined", path: ".", from, to: full, command: moveCommand(full) };
  }

  const log = git(ctx, deps, ["log", "--oneline", "--no-merges", `HEAD..${full}`]).stdout;
  const merged = git(ctx, deps, ["merge", "--no-edit", "-m", `merge upstream cloudflare/cloudflare-os ${full.slice(0, 12)}`, full]);
  if (!succeeded(merged)) {
    return blocked("incomplete", `The merge stopped on conflicts. Resolve them, \`git add\` the files and \`git commit --no-edit\`, then \`bun install\`.\n${merged.stdout}`,
      { behind: true, command: moveCommand(full), from, to: full });
  }
  mkdirSync(join(ctx.root, ".cf-os"), { recursive: true });
  const brief = join(ctx.root, BRIEF);
  writeFileSync(brief, `# Upstream merge ${from.slice(0, 12)} -> ${full.slice(0, 12)} (${deps.now().toISOString()})\n\n${log}`);
  const install = deps.spawn("bun", ["install"], { cwd: ctx.root, capture: true });
  const problems = succeeded(install) ? [] : ["`bun install` failed after the merge. Run it again to see why, and fix that first."];
  const floor = floors.find(missingFloor);
  if (floor) problems.push(`HEAD still does not contain ${floor}.`);
  return { status: "moved", path: ".", from, to: full, commits, brief, installed: succeeded(install), problems };
}

/** `cf-os update`: merges upstream's main, or `--to <commit>` on it. */
export async function run(args: CommandArgs, ctx: Context): Promise<number> {
  const deps = defaultDeps();
  let to = args.values.to as string | undefined;
  if (!to) {
    const fetched = git(ctx, deps, ["fetch", "--quiet", UPSTREAM, "main"]);
    if (!succeeded(fetched)) {
      ctx.out.log(`Could not fetch ${UPSTREAM} main: ${fetched.stderr?.trim() || fetched.error?.message}`);
      return 1;
    }
    to = git(ctx, deps, ["rev-parse", "FETCH_HEAD"]).stdout.trim();
  }
  const result = await movePin(to, ctx, { dryRun: args.values["dry-run"] === true }, deps);
  switch (result.status) {
    case "current": ctx.out.log(`Already up to date: HEAD contains ${result.to}.`); return 0;
    case "behind": ctx.out.log(`${result.commits ?? "Some"} upstream commit(s) to merge, up to ${result.to}. Nothing was changed.`); return 0;
    case "declined": ctx.out.log(`Nothing was merged. Later: \`${result.command}\`.`); return 1;
    case "blocked": ctx.out.log(result.reason); return 1;
    case "moved":
      ctx.out.log(`Merged ${result.commits ?? "the"} upstream commit(s) up to ${result.to}; ${BRIEF} lists them.` +
        (result.problems.length ? `\n${result.problems.join("\n")}` : "\nNext: `bun run lint`, `bun run cf-os check`."));
      return result.problems.length ? 1 : 0;
  }
}
