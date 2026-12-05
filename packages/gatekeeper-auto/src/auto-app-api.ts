// The app UI's capability: each method runs against the account Durable Object, so it acts as the
// signed-in person and nothing else.

import { RpcTarget } from "cloudflare:workers";
import { validateRpc } from "capnweb-validate";
import type { AutoAppApi } from "./app-types";
import type { AutoAccount } from "./auto-account";

@validateRpc()
export class AutoAppApiImpl extends RpcTarget implements AutoAppApi {
  readonly #account: DurableObjectStub<AutoAccount>;

  constructor(account: DurableObjectStub<AutoAccount>) {
    super();
    this.#account = account;
  }

  me() {
    return this.#account.me();
  }

  tools() {
    return this.#account.tools();
  }

  callTool(name: string, args: Record<string, unknown>) {
    return this.#account.callTool(name, args);
  }
}
