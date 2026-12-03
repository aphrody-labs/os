// A dependency's CLI (`cf`, `wrangler`), for a SpawnTool to run from the project root: `<runtime> <entry>`
// when the entry point behind its `.bin` shim can be found, which saves a package-manager hop per call,
// as `wrangler deploy` does in deploy.ts. Otherwise `bun x <bin>` (bun-command.ts).

import { resolveBinEntry } from "@gadgets/scripts/bin-entry";
import { bunCommand } from "./bun-command.ts";

/** `[command, args]` running `bin` with `args`, as installed in `root`'s `node_modules`. */
export async function localBin(root: string, bin: string, args: string[]): Promise<[string, string[]]> {
  const entry = resolveBinEntry(root, bin);
  return entry ? [process.execPath, [entry, ...args]] : bunCommand(["exec", bin, ...args]);
}
