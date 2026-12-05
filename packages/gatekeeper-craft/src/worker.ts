// Craft: a per-person link to the Craft cloud (craft.aphrody.app). Connecting runs Craft's device
// sign-in in the browser; afterwards the account's management page lists the apps and files of the
// person and reads and writes their files at their own request. No agent reads or writes through it.

import { RpcTarget, WorkerEntrypoint, RpcStub as NativeRpcStub } from "cloudflare:workers";
import { validateRpc } from "capnweb-validate";
import type {
  AccountDescription,
  AppUiContext,
  GatekeeperConnectCallback,
  GatekeeperConnectOptions,
  GatekeeperUiFrame,
  GatekeeperUser,
  GatekeeperUserVerifier,
  ResourceConfiguratorFrame,
  SupportedResource,
  VendorDescription,
} from "@gadgets/workshop-shared/gatekeeper";
import { workerVersionTag } from "@gadgets/workshop-shared/gatekeeper";
import { INVALID_LINK_HTML, connectHandoffPageHtml, devicePageHtml, errorPageHtml, htmlResponse } from "@gadgets/gatekeeper-kit/connect-pages";
import { NONCE_BYTES, generateNonce } from "@gadgets/gatekeeper-kit/connect-nonce";
import { CraftAppApiImpl } from "./craft-app-api";
import APP_HTML from "./generated/app.txt";
import ACCOUNT_CONFIGURATOR_HTML from "./generated/account-configurator-ui.txt";
import type { CraftAccountConfiguratorRpc } from "./configurator/account-configurator-types";
import type { CraftAccount as CraftAccountDo, LinkStep } from "./craft-account";

export { CraftAccount } from "./craft-account";

declare global {
  namespace Cloudflare {
    interface Env {
      // The Worker's public address, `<origin>/gatekeeper/<slug>`; the deploy sets it for every Gatekeeper.
      BASE_URL: string;
    }
  }
}

const CRAFT_ICON = {
  url:
    "data:image/svg+xml," +
    encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256' fill='currentColor'>" +
        "<path d='M216 72h-84.69L104.1 52.7A16 16 0 0 0 92.69 48H40a16 16 0 0 0-16 16v128a16 16 0 0 0 16 16h176a16 16 0 0 0 16-16V88a16 16 0 0 0-16-16Z'/></svg>",
    ),
};

/** The Worker's own public address, `<origin>/gatekeeper/craft`, which the deploy sets. */
function baseUrl(env: Cloudflare.Env): string {
  return env.BASE_URL.replace(/\/+$/, "");
}

/** The one resource a Craft connection is: the whole account, under the Craft cloud's address. */
function accountResource(env: Cloudflare.Env): SupportedResource {
  return {
    id: "account",
    urlPattern: `${env.CRAFT_CLOUD_URL.replace(/\/+$/, "")}/*`,
    title: "Craft account",
    description: "Your Craft apps and files, opened from the Craft page.",
    icon: CRAFT_ICON,
  };
}

const ID_PATTERN = /^[0-9a-f]{64}$/;
const NONCE_PATTERN = new RegExp(`^[0-9a-f]{${NONCE_BYTES * 2}}$`);

/** Serves the connect link: `<base>/<account>/<nonce>`, one page per step of the sign-in. */
export default {
  async fetch(req: Request, env: Cloudflare.Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const basePath = new URL(baseUrl(env)).pathname;
    const parts = url.pathname.slice(basePath.length).split("/");
    if (req.method !== "GET" || !url.pathname.startsWith(`${basePath}/`) || parts.length !== 3 ||
        !ID_PATTERN.test(parts[1]) || !NONCE_PATTERN.test(parts[2])) {
      return new Response("Not Found", { status: 404 });
    }
    let account: DurableObjectStub<CraftAccountDo>;
    try {
      account = ctx.exports.CraftAccount.get(ctx.exports.CraftAccount.idFromString(parts[1]));
    } catch {
      return htmlResponse(INVALID_LINK_HTML);
    }
    let step: LinkStep;
    try {
      step = await account.step(parts[2]);
    } catch {
      return htmlResponse(errorPageHtml("Craft could not start the sign-in", "Start the connection again in a moment."), 502);
    }
    switch (step.kind) {
      case "waiting":
        return htmlResponse(devicePageHtml({
          vendor: "Craft",
          verifyUrl: step.verifyUrl,
          userCode: step.userCode,
          nextUrl: `${baseUrl(env)}/${parts[1]}/${step.nextNonce}`,
          intervalSeconds: step.intervalSeconds,
        }));
      case "done":
        return htmlResponse(connectHandoffPageHtml(step.handoff));
      case "refused":
        return htmlResponse(errorPageHtml(step.title, step.detail), 409);
      case "invalid":
        return htmlResponse(INVALID_LINK_HTML);
    }
  },
};

/** The configurator frame's `ui`: the account's resource URL, the Craft cloud's address with a trailing slash. */
@validateRpc()
class CraftAccountConfiguratorUI extends RpcTarget implements CraftAccountConfiguratorRpc {
  readonly #url: string;

  constructor(cloudUrl: string) {
    super();
    this.#url = `${cloudUrl.replace(/\/+$/, "")}/`;
  }

  resourceUrl(): Promise<string> {
    return Promise.resolve(this.#url);
  }
}

@validateRpc()
export class GatekeeperVendor extends WorkerEntrypoint<Cloudflare.Env> {
  describe(): Promise<VendorDescription> {
    return Promise.resolve({
      displayName: "Craft",
      url: "https://craft.aphrody.app",
      logo: CRAFT_ICON,
      tagline: "Open and save your Craft files",
      description:
        "Connect your Craft account to browse your Craft apps and files, and open or save a file from the Craft page.",
      providesAuth: false,
      autoProvisionsAccount: false,
    });
  }

  async versionTag(): Promise<string | undefined> {
    return workerVersionTag(this.env);
  }

  /** Starts a Craft sign-in on a new account; the link shows the code and completes when it is approved. */
  async connectAccount(callback: Fetcher<GatekeeperConnectCallback>, _options?: GatekeeperConnectOptions): Promise<{ url: string }> {
    const accountId = this.ctx.exports.CraftAccount.newUniqueId();
    const nonce = generateNonce();
    await this.ctx.exports.CraftAccount.get(accountId).setCallback(callback, nonce);
    return { url: `${baseUrl(this.env)}/${accountId.toString()}/${nonce}` };
  }

  /** The whole account is the one resource a connection to Craft offers. */
  getSupportedResources(): Promise<SupportedResource[]> {
    return Promise.resolve([accountResource(this.env)]);
  }

  /** Craft offers no agent-facing types: the account is a management page only. */
  getTypeScriptTypes(): Promise<string> {
    return Promise.resolve("");
  }
}

@validateRpc()
export class CraftUser extends WorkerEntrypoint<Cloudflare.Env, { userObjectId: string }> implements GatekeeperUser {
  #account() {
    return this.ctx.exports.CraftAccount.get(this.ctx.exports.CraftAccount.idFromString(this.ctx.props.userObjectId));
  }

  describe(): Promise<AccountDescription> {
    return Promise.resolve({
      displayName: "Craft",
      avatar: CRAFT_ICON,
      providesUi: { title: "Craft", icon: CRAFT_ICON },
    });
  }

  getSupportedResources(): Promise<SupportedResource[]> {
    return Promise.resolve([accountResource(this.env)]);
  }

  getGatekeeperClassFor(_url: string): never {
    throw new Error("Craft is not offered to agents: its files are used from the Craft page in Connections.");
  }

  /** Confirms the whole-account connection: its one resource URL is the Craft cloud's address. */
  startResourceConfigurator(resourceTypeId: string): Promise<ResourceConfiguratorFrame> {
    if (resourceTypeId !== "account") throw new Error(`Craft has no resource type ${resourceTypeId}.`);
    return Promise.resolve({
      iframeHtml: ACCOUNT_CONFIGURATOR_HTML,
      ui: new NativeRpcStub(new CraftAccountConfiguratorUI(this.env.CRAFT_CLOUD_URL)),
    });
  }

  /** The management page: the apps and files of this account, opened by the person in Connections. */
  startAppUi(_context: AppUiContext): Promise<GatekeeperUiFrame> {
    return Promise.resolve({ iframeHtml: APP_HTML, ui: new NativeRpcStub(new CraftAppApiImpl(this.#account())) });
  }

  ensureResources(_resourceTypeIds: string[]): Promise<{ url?: string }> {
    return Promise.resolve({});
  }

  async revoke(): Promise<void> {
    await this.#account().revoke();
  }

  reconnect(): Promise<{ url: string }> {
    throw new Error("Connect Craft again from the Connections page; a reconnect is not staged for Craft.");
  }

  commitReconnect(_stageId: string): Promise<void> {
    throw new Error("Craft has no staged reconnect.");
  }

  getAuthenticatedEmail(): Promise<string | null> {
    return Promise.resolve(null);
  }

  getVerifier(): Promise<Fetcher<GatekeeperUserVerifier>> {
    return Promise.resolve(this.ctx.exports.CraftVerifier({ props: { userObjectId: this.ctx.props.userObjectId } }));
  }
}

/** The verifier the Workshop asks for. Craft's pages read nothing for other people, so it admits no one else. */
@validateRpc()
export class CraftVerifier extends WorkerEntrypoint<Cloudflare.Env, { userObjectId: string }> implements GatekeeperUserVerifier {
  verify(): void {}
}
