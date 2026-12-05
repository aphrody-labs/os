// The account Durable Object: one person's Craft link. It holds the device sign-in while the person
// approves it, then the Craft session, in the kit's CredentialCoordinator as the OAuth gatekeepers keep
// their grants. Every call into Craft runs here, under that session.

import { DurableObject } from "cloudflare:workers";
import { validateRpc } from "capnweb-validate";
import type { ConnectHandoff, GatekeeperConnectCallback } from "@gadgets/workshop-shared/gatekeeper";
import { advanceToOAuth, claimOAuth, peekOAuth, putInitiation } from "@gadgets/gatekeeper-kit/connect-handshake";
import { CredentialCoordinator, isConnectionSuperseded } from "@gadgets/gatekeeper-kit/credentials";
import { notifyCredentialsExpiredOnce } from "@gadgets/gatekeeper-kit/credential-expiry";
import {
  CraftCloud, CraftCloudError, endSession, pollDeviceSignIn, startDeviceSignIn, type CraftEntry, type CraftMe,
} from "./craft-cloud";
import { obsContext } from "./observability";

const VENDOR_ID = "craft";
const logger = obsContext.createLogger({ component: "gatekeeper.craft", vendorId: VENDOR_ID });

/** The Craft session this account holds. */
export type CraftGrant = { token: string; display: string; email: string | null };

/** What the sign-in carries from its first step to the last: the secret to poll with and the page to show. */
type DeviceAttempt = { deviceCode: string; verifyUrl: string; intervalSeconds: number; startedUnder: string };

/**
 * One step of the connect link. `waiting` is the page that shows the code and reloads `nextNonce`;
 * `done` is the handoff that ends the flow; `refused` and `invalid` end it without a connection.
 */
export type LinkStep =
  | { kind: "waiting"; verifyUrl: string; userCode: string; nextNonce: string; intervalSeconds: number }
  | { kind: "done"; handoff: ConnectHandoff }
  | { kind: "refused"; title: string; detail: string }
  | { kind: "invalid" };

/** The short code the sign-in page takes, from the verify URL Craft returned. */
function userCodeOf(verifyUrl: string): string {
  const code = new URL(verifyUrl).searchParams.get("code");
  if (!code) throw new Error("Craft's sign-in address carries no code.");
  return code;
}

/** Whether a failed poll says nothing final: a network fault, a rate limit or a server error. */
function transient(error: unknown): boolean {
  return !(error instanceof CraftCloudError) || error.status === 429 || error.status >= 500;
}

@validateRpc()
export class CraftAccount extends DurableObject<Cloudflare.Env> {
  readonly #creds = new CredentialCoordinator<CraftGrant>(this.ctx.storage.kv, { vendorId: VENDOR_ID });
  /** Serializes steps: a poll claims the attempt, and two polls must not both claim it. */
  #queue: Promise<unknown> = Promise.resolve();

  #serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(run, run);
    this.#queue = next.catch(() => {});
    return next;
  }

  /** Records the connect link's first nonce and the callback that finishes the connection. */
  async setCallback(callback: Fetcher<GatekeeperConnectCallback>, initiationNonce: string): Promise<void> {
    this.ctx.storage.kv.put("callback", callback);
    putInitiation(this.ctx.storage.kv, initiationNonce, Date.now());
  }

  /** One step of the connect link `nonce` names: the first opens the sign-in, later ones poll it. */
  step(nonce: string): Promise<LinkStep> {
    return this.#serial(() => this.#step(nonce));
  }

  async #step(nonce: string): Promise<LinkStep> {
    const kv = this.ctx.storage.kv;
    const attempt = peekOAuth<DeviceAttempt>(kv, nonce, Date.now());
    if (attempt) return this.#poll(nonce, attempt);

    const device = await startDeviceSignIn(this.env.CRAFT_CLOUD_URL);
    const next = advanceToOAuth<DeviceAttempt>(kv, nonce, Date.now(), {
      deviceCode: device.device_code,
      verifyUrl: device.verify_url,
      intervalSeconds: device.interval,
      startedUnder: this.#creds.connectionGeneration(),
    });
    if (next === null) return { kind: "invalid" };
    return {
      kind: "waiting",
      verifyUrl: device.verify_url,
      userCode: userCodeOf(device.verify_url),
      nextNonce: next,
      intervalSeconds: device.interval,
    };
  }

  async #poll(nonce: string, attempt: DeviceAttempt): Promise<LinkStep> {
    const kv = this.ctx.storage.kv;
    const base = this.env.CRAFT_CLOUD_URL;
    const waiting: LinkStep = {
      kind: "waiting",
      verifyUrl: attempt.verifyUrl,
      userCode: userCodeOf(attempt.verifyUrl),
      nextNonce: nonce,
      intervalSeconds: attempt.intervalSeconds,
    };
    let polled: Awaited<ReturnType<typeof pollDeviceSignIn>>;
    try {
      polled = await pollDeviceSignIn(base, attempt.deviceCode);
    } catch (error) {
      if (transient(error)) {
        logger.warn("Craft sign-in poll failed; the page will ask again", { event: "craft.device.poll.transient", error });
        return waiting;
      }
      logger.error("Craft refused the sign-in poll", { event: "craft.device.poll.refused", error });
      claimOAuth(kv, nonce, Date.now());
      return { kind: "refused", title: "Craft refused the sign-in", detail: "Start the connection again from the Workshop." };
    }
    if (polled.state === "pending") return waiting;
    if (polled.state === "expired") {
      claimOAuth(kv, nonce, Date.now());
      return { kind: "refused", title: "This sign-in has expired", detail: "Start the connection again from the Workshop." };
    }

    // Approved: the attempt is spent, so a replayed link cannot connect again.
    const claimed = claimOAuth<DeviceAttempt>(kv, nonce, Date.now());
    if (claimed === null) return { kind: "invalid" };
    let me: CraftMe;
    try {
      me = await new CraftCloud(base, polled.token).me();
    } catch (error) {
      logger.error("could not read the Craft account behind an approved sign-in", { event: "craft.account.identity.failed", error });
      await endSession(base, polled.token).catch(() => {});
      return { kind: "refused", title: "Craft did not confirm the account", detail: "Start the connection again from the Workshop." };
    }
    try {
      this.#creds.connect({ token: polled.token, display: me.display, email: me.email }, { ifGeneration: claimed.startedUnder });
    } catch (error) {
      if (!isConnectionSuperseded(error)) throw error;
      await endSession(base, polled.token).catch(() => {});
      return { kind: "refused", title: "This account's connection changed", detail: "Start again from the Workshop." };
    }
    const callback = kv.get<Fetcher<GatekeeperConnectCallback>>("callback");
    if (callback === undefined) return { kind: "invalid" };
    const handoff = await callback.complete(this.ctx.exports.CraftUser({ props: { userObjectId: this.ctx.id.toString() } }));
    return { kind: "done", handoff };
  }

  /** The signed-in person, as Craft knows them. */
  me(): Promise<CraftMe> {
    return this.#withSession((craft) => craft.me());
  }

  /** The web apps this deployment serves. */
  apps(): Promise<string[]> {
    return this.#withSession((craft) => craft.apps());
  }

  /** The entries of one folder (`""` is the root). */
  list(folder: string): Promise<CraftEntry[]> {
    return this.#withSession((craft) => craft.list(folder));
  }

  /** One file's entry and content. */
  read(id: string): Promise<{ entry: CraftEntry; bytes: Uint8Array }> {
    return this.#withSession(async (craft) => ({ entry: await craft.stat(id), bytes: await craft.read(id) }));
  }

  /** Replaces a file's content; `etag` is the version the caller last read, and a newer one is refused. */
  write(id: string, bytes: Uint8Array, etag?: string): Promise<CraftEntry> {
    return this.#withSession((craft) => craft.write(id, bytes, etag));
  }

  /** Creates a file in `folder`. */
  create(folder: string, name: string, bytes: Uint8Array): Promise<CraftEntry> {
    return this.#withSession((craft) => craft.create(folder, name, bytes));
  }

  /** Ends the Craft session and forgets it. */
  async revoke(): Promise<void> {
    const grant = this.#creds.stored();
    this.#creds.clear();
    if (grant) await endSession(this.env.CRAFT_CLOUD_URL, grant.token).catch(() => {});
  }

  async #withSession<T>(run: (craft: CraftCloud) => Promise<T>): Promise<T> {
    const grant = this.#creds.stored();
    if (!grant) throw new Error("Craft is not connected. Connect it again from the Connections page.");
    try {
      return await run(new CraftCloud(this.env.CRAFT_CLOUD_URL, grant.token));
    } catch (error) {
      if (error instanceof CraftCloudError && error.status === 401) {
        await notifyCredentialsExpiredOnce(this.ctx.storage.kv, this.ctx.storage.kv.get<Fetcher<GatekeeperConnectCallback>>("callback"), VENDOR_ID);
        throw new Error("Craft signed you out. Connect it again from the Connections page.", { cause: error });
      }
      throw error;
    }
  }
}
