// Take-over of a hosted instance as a command line gives it, shared by `init --take-over` and `import`.

import {
  takeoverArgs,
  takeoverFlags,
  takeOverInstance,
  UsageError,
  type CommandArgs,
  type Context,
  type TakeoverFlags,
} from "./context.ts";

/** A take-over as a command line gives it: the instance, and everything said about it and where to find it. */
export interface TakeOverCommand {
  /** The instance to take over. */
  instance: string;
  /** What `--router`, `--backend`, `--release` and `--commit` gave. */
  flags: TakeoverFlags;
  /** `--account`, when given. */
  account?: string;
  /** `--profile`, when given. */
  profile?: string;
  /** `--config`, when given, as it was typed. */
  config?: string;
}

/**
 * {@link TakeOverCommand} as the arguments after a command's name and the instance: `--account`,
 * then the take-over's own flags in the order the hosted deploy flow prints them, then `--profile`.
 */
function handedOn({ flags, account, profile }: TakeOverCommand): string[] {
  return [
    ...account ? ["--account", account] : [],
    ...takeoverArgs(flags),
    ...profile ? ["--profile", profile] : [],
  ];
}

/**
 * The command that carries `takeOver` out with nobody to ask: `cf-os import`, run in the project,
 * with every flag the take-over was given, writing into `out`. It moves the project's Cloudflare OS
 * pin forward to the release the instance runs, then writes what it found.
 */
export function importCommand(takeOver: TakeOverCommand, out: string): string {
  return [
    "bun run cf-os import", takeOver.instance, ...handedOn(takeOver),
    ...takeOver.config ? ["--config", takeOver.config] : [],
    "--out", out,
  ].join(" ");
}

/**
 * The command that carries `takeOver` out at a terminal: `cf-os init --take-over`, run in the
 * project, with every flag the take-over was given, and `--out` when `out` names a file to write
 * other than the one read.
 */
export function initCommand(takeOver: TakeOverCommand, out?: string): string {
  return [
    "bun run cf-os init --take-over", takeOver.instance, ...handedOn(takeOver),
    ...takeOver.config ? ["--config", takeOver.config] : [],
    ...out ? ["--out", out] : [],
  ].join(" ");
}

/** A Cloudflare account ID, as `--account` takes it. */
const ACCOUNT_ID = /^[a-f\d]{32}$/i;

/** What the take-over flags are for, said when one is given without `--take-over`. */
const FLAGS_NEED_TAKE_OVER =
  "--router, --backend, --release, --commit and --pdf-renderer are for the takeover of a hosted instance: pass " +
  "--take-over <instance> with them.";

/**
 * The take-over `values` ask for, each value checked to be of the form its flag takes, `--account`
 * among `given` included; undefined when `--take-over` was not given. A flag that describes an
 * instance, given without one, is a {@link UsageError}, as is a value of the wrong form: both before
 * anything is cloned or read.
 */
export function takeOverOf(values: CommandArgs["values"], given: Context["flags"]): TakeOverCommand | undefined {
  const instance = takeOverInstance(values);
  const flags = takeoverFlags(values);
  if (instance === undefined) {
    if (takeoverArgs(flags).length) throw new UsageError(FLAGS_NEED_TAKE_OVER);
    return undefined;
  }
  if (given.account !== undefined && !ACCOUNT_ID.test(given.account)) {
    throw new UsageError(`--account must be a 32-hex account ID, not "${given.account}".`);
  }
  return { instance, flags, account: given.account, profile: given.profile, config: given.config };
}
