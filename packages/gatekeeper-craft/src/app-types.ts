// The interface of this gatekeeper's app UI: the capability the Craft page in Connections drives. It
// lists the apps the deployment serves, the folders and files of the signed-in person, and reads and
// writes their files at the person's own request.

import type { CraftEntry, CraftMe } from "./craft-cloud";

export type { CraftEntry, CraftMe };

/** The Craft file manager's capability. Every call runs as the signed-in person. */
export interface CraftAppApi {
  /** The signed-in person and the apps this deployment serves. */
  me(): Promise<CraftMe>;
  /** The names of the web apps this deployment serves. */
  apps(): Promise<string[]>;
  /** The entries of `folder` (`""` is the root). */
  list(folder: string): Promise<CraftEntry[]>;
  /** One file's entry and its bytes. Files over the transfer limit are refused. */
  read(id: string): Promise<{ entry: CraftEntry; bytes: Uint8Array }>;
  /** Replaces a file's bytes. `etag` is the version last read; a newer version on Craft is refused. */
  write(id: string, bytes: Uint8Array, etag?: string): Promise<CraftEntry>;
  /** Creates a file named `name` in `folder` with `bytes`. */
  create(folder: string, name: string, bytes: Uint8Array): Promise<CraftEntry>;
}
