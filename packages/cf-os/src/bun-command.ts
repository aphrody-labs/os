// `[command, args]` running a package-manager command with Bun: `exec <bin> ...` runs a workspace
// binary through `bunx`, anything else is a package.json script (`bun run <script>`). The names, not
// absolute paths, so the commands printed for the operator are the ones they can type.

export function bunCommand(args: string[]): [string, string[]] {
  return args[0] === "exec" ? ["bunx", args.slice(1)] : ["bun", ["run", ...args]];
}
