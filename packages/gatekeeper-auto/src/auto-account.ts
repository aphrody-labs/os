// The account Durable Object: one person's Auto link. It holds the device sign-in while the person
// approves it, then the Auto session, in the kit's CredentialCoordinator as the OAuth gatekeepers keep
// their grants. Every call into Auto runs here, under that session.

import { DurableObject } from "cloudflare:workers";
import { validateRpc } from "capnweb-validate";
import type { ConnectHandoff, GatekeeperConnectCallback } from "@gadgets/workshop-shared/gatekeeper";
import { advanceToOAuth, claimOAuth, peekOAuth, putInitiation } from "@gadgets/gatekeeper-kit/connect-handshake";
import { CredentialCoordinator, isConnectionSuperseded } from "@gadgets/gatekeeper-kit/credentials";
import { notifyCredentialsExpiredOnce } from "@gadgets/gatekeeper-kit/credential-expiry";
import {
  AutoCloud, AutoCloudError, pollDeviceSignIn, signOut, startDeviceSignIn, type AutoMe, type AutoTool,
} from "./auto-cloud";
import { obsContext } from "./observability";

const VENDOR_ID = "auto";
const logger = obsContext.createLogger({ component: "gatekeeper.auto", vendorId: VENDOR_ID });

/** The Auto session this account holds. */
export type AutoGrant = { token: string; name: string; email: string };

/** What the sign-in carries from its first step to the last. */
type DeviceAttempt = { deviceCode: string; userCode: string; verifyUrl: string; intervalSeconds: number; startedUnder: string };

/**
 * One step of the connect link. `waiting` is the page that shows the code and reloads `nextNonce`;
 * `done` is the handoff that ends the flow; `refused` and `invalid` end it without a connection.
 */
export type LinkStep =
  | { kind: "waiting"; verifyUrl: string; userCode: string; nextNonce: string; intervalSeconds: number }
  | { kind: "done"; handoff: ConnectHandoff }
  | { kind: "refused"; title: string; detail: string }
  | { kind: "invalid" };

/** Whether a failed poll says nothing final: a network fault, a rate limit or a server error. */
function transient(error: unknown): boolean {
  return !(error instanceof AutoCloudError) || error.status === 429 || error.status >= 500;
}

@validateRpc()
export class AutoAccount extends DurableObject<Cloudflare.Env> {
  readonly #creds = new CredentialCoordinator<AutoGrant>(this.ctx.storage.kv, { vendorId: VENDOR_ID });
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

    const device = await startDeviceSignIn(this.env.AUTO_URL, this.env.AUTO_CLIENT_ID);
    const next = advanceToOAuth<DeviceAttempt>(kv, nonce, Date.now(), {
      deviceCode: device.device_code,
      userCode: device.user_code,
      verifyUrl: device.verification_uri_complete,
      intervalSeconds: device.interval,
      startedUnder: this.#creds.connectionGeneration(),
    });
    if (next === null) return { kind: "invalid" };
    return {
      kind: "waiting",
      verifyUrl: device.verification_uri_complete,
      userCode: device.user_code,
      nextNonce: next,
      intervalSeconds: device.interval,
    };
  }

  async #poll(nonce: string, attempt: DeviceAttempt): Promise<LinkStep> {
    const kv = this.ctx.storage.kv;
    const base = this.env.AUTO_URL;
    const waiting: LinkStep = {
      kind: "waiting",
      verifyUrl: attempt.verifyUrl,
      userCode: attempt.userCode,
      nextNonce: nonce,
      intervalSeconds: attempt.intervalSeconds,
    };
    const refuse = (title: string, detail: string): LinkStep => {
      claimOAuth(kv, nonce, Date.now());
      return { kind: "refused", title, detail };
    };
    let polled: Awaited<ReturnType<typeof pollDeviceSignIn>>;
    try {
      polled = await pollDeviceSignIn(base, this.env.AUTO_CLIENT_ID, attempt.deviceCode);
    } catch (error) {
      if (transient(error)) {
        logger.warn("Auto sign-in poll failed; the page will ask again", { event: "auto.device.poll.transient", error });
        return waiting;
      }
      logger.error("Auto refused the sign-in poll", { event: "auto.device.poll.refused", error });
      return refuse("Auto refused the sign-in", "Start the connection again from the Workshop.");
    }
    if (polled.state === "pending") return waiting;
    if (polled.state === "expired") return refuse("This sign-in has expired", "Start the connection again from the Workshop.");
    if (polled.state === "denied") return refuse("The sign-in was declined", "Start the connection again if you still want it.");

    // Approved: the attempt is spent, so a replayed link cannot connect again.
    const claimed = claimOAuth<DeviceAttempt>(kv, nonce, Date.now());
    if (claimed === null) return { kind: "invalid" };
    let me: AutoMe;
    try {
      me = await new AutoCloud(base, polled.token).me();
    } catch (error) {
      logger.error("could not read the Auto account behind an approved sign-in", { event: "auto.account.identity.failed", error });
      await signOut(base, polled.token).catch(() => {});
      return { kind: "refused", title: "Auto did not confirm the account", detail: "Start the connection again from the Workshop." };
    }
    try {
      this.#creds.connect({ token: polled.token, name: me.name, email: me.email }, { ifGeneration: claimed.startedUnder });
    } catch (error) {
      if (!isConnectionSuperseded(error)) throw error;
      await signOut(base, polled.token).catch(() => {});
      return { kind: "refused", title: "This account's connection changed", detail: "Start again from the Workshop." };
    }
    const callback = kv.get<Fetcher<GatekeeperConnectCallback>>("callback");
    if (callback === undefined) return { kind: "invalid" };
    const handoff = await callback.complete(this.ctx.exports.AutoUser({ props: { userObjectId: this.ctx.id.toString() } }));
    return { kind: "done", handoff };
  }

  /** The signed-in person, as Auto knows them. */
  me(): Promise<AutoMe> {
    return this.#withSession((auto) => auto.me());
  }

  /** The MCP tools Auto serves to this session. */
  tools(): Promise<AutoTool[]> {
    return this.#withSession((auto) => auto.tools());
  }

  /** Runs one of Auto's MCP tools as the signed-in person. */
  callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.#withSession((auto) => auto.callTool(name, args));
  }

  /** Ends the Auto session and forgets it. */
  async revoke(): Promise<void> {
    const grant = this.#creds.stored();
    this.#creds.clear();
    if (grant) await signOut(this.env.AUTO_URL, grant.token).catch(() => {});
  }

  async #withSession<T>(run: (auto: AutoCloud) => Promise<T>): Promise<T> {
    const grant = this.#creds.stored();
    if (!grant) throw new Error("Auto is not connected. Connect it again from the Connections page.");
    try {
      return await run(new AutoCloud(this.env.AUTO_URL, grant.token));
    } catch (error) {
      if (error instanceof AutoCloudError && error.status === 401) {
        await notifyCredentialsExpiredOnce(this.ctx.storage.kv, this.ctx.storage.kv.get<Fetcher<GatekeeperConnectCallback>>("callback"), VENDOR_ID);
        throw new Error("Auto signed you out. Connect it again from the Connections page.", { cause: error });
      }
      throw error;
    }
  }
}
