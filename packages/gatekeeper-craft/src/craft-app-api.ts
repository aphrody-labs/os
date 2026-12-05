// The app UI's capability: each method runs against the account Durable Object, so it acts as the
// signed-in person and nothing else. Files pass through this Worker in full, so their size is bounded.

import { RpcTarget } from "cloudflare:workers";
import { validateRpc } from "capnweb-validate";
import type { CraftAppApi } from "./app-types";
import type { CraftAccount } from "./craft-account";

// shortcut: a file moves through this Worker whole, so the limit keeps one request inside Worker memory; upgrade to chunked transfer for larger files.
const MAX_FILE_BYTES = 16 * 1024 * 1024;

function checked(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error(`Files over ${MAX_FILE_BYTES / (1024 * 1024)} MiB cannot be moved through the Craft page.`);
  }
  return bytes;
}

@validateRpc()
export class CraftAppApiImpl extends RpcTarget implements CraftAppApi {
  readonly #account: DurableObjectStub<CraftAccount>;

  constructor(account: DurableObjectStub<CraftAccount>) {
    super();
    this.#account = account;
  }

  me() {
    return this.#account.me();
  }

  apps() {
    return this.#account.apps();
  }

  list(folder: string) {
    return this.#account.list(folder);
  }

  async read(id: string) {
    const file = await this.#account.read(id);
    checked(file.bytes);
    return file;
  }

  write(id: string, bytes: Uint8Array, etag?: string) {
    return this.#account.write(id, checked(bytes), etag);
  }

  create(folder: string, name: string, bytes: Uint8Array) {
    return this.#account.create(folder, name, checked(bytes));
  }
}
