// Invoicing: an auto-provisioned gatekeeper whose account gives the agent and gadgets an `INVOICING` binding over the
// Aphrody Auto engines (EN 16931 / Factur-X, PDF rendering), compiled from the Rust crate `aphrody-auto` to wasm.
// Everything is computed from the caller's input; nothing leaves the Worker, so there are no observations or actions.

import { DurableObject, RpcStub, RpcTarget, WorkerEntrypoint } from "cloudflare:workers";
import { skipRpcValidation, validateRpc } from "capnweb-validate";
import type {
  AccountDescription,
  ActionKind,
  AgentCatalog,
  ApprovalQueue,
  Gatekeeper,
  GatekeeperConnectCallback,
  GatekeeperConnectOptions,
  GatekeeperUser,
  GatekeeperUserVerifier,
  ResourceConfiguratorFrame,
  ResourceDescription,
  SupportedResource,
  VendorDescription,
} from "@gadgets/workshop-shared/gatekeeper";
import { workerVersionTag } from "@gadgets/workshop-shared/gatekeeper";
import { call_wasm, initSync } from "@aphrody/aphrody-auto";
import autoWasm from "@aphrody/aphrody-auto/auto_bg.wasm";
import type { InvoiceDocument, InvoiceTotals, InvoicingSession } from "./types.js";
import TYPES_CODE from "./types.txt";

initSync({ module: autoWasm });

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const json = (value: unknown) => encoder.encode(JSON.stringify(value));
/** Runs an engine operation; its refusals (a quote sent to Factur-X, invalid JSON) become plain `Error`s for RPC. */
function call(op: string, input: Uint8Array): Uint8Array {
  try {
    return call_wasm(op, input);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error), { cause: error });
  }
}

const INVOICING_ICON = {
  url:
    "data:image/svg+xml," +
    encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256' fill='currentColor'>" +
        "<path d='M213.66 82.34l-56-56A8 8 0 0 0 152 24H56a16 16 0 0 0-16 16v176a16 16 0 0 0 16 16h144a16 16 0 0 0 16-16V88a8 8 0 0 0-2.34-5.66ZM160 51.31 188.69 80H160ZM200 216H56V40h88v48a8 8 0 0 0 8 8h48v120Zm-40-64a8 8 0 0 1-8 8H104a8 8 0 0 1 0-16h48a8 8 0 0 1 8 8Zm0-32a8 8 0 0 1-8 8H104a8 8 0 0 1 0-16h48a8 8 0 0 1 8 8Z'/></svg>",
    ),
};

@validateRpc()
export class InvoicingSessionImpl extends RpcTarget implements InvoicingSession {
  async totals(document: InvoiceDocument): Promise<InvoiceTotals> {
    return JSON.parse(decoder.decode(call("totals", json(document)))) as InvoiceTotals;
  }

  async renderPdf(document: InvoiceDocument): Promise<Uint8Array> {
    return call("render_pdf", json(document));
  }

  async facturX(document: InvoiceDocument): Promise<Uint8Array> {
    return call("facturx", json({ doc: document, timestamp: Math.floor(Date.now() / 1000) }));
  }

  async ciiXml(document: InvoiceDocument): Promise<string> {
    return decoder.decode(call("xml_cii", json(document)));
  }

  async extractXml(pdf: Uint8Array): Promise<string | null> {
    const xml = decoder.decode(call("extract_xml", pdf));
    return xml.length ? xml : null;
  }

  async verifyPdfA(pdf: Uint8Array): Promise<string[]> {
    return JSON.parse(decoder.decode(call("verify_pdfa", pdf))) as string[];
  }
}

@validateRpc()
export class InvoicingGatekeeper
  extends DurableObject<Cloudflare.Env>
  implements Gatekeeper<InvoicingSession>
{
  /** Describes the ambient Invoicing binding. */
  async describe(): Promise<ResourceDescription> {
    return {
      url: "invoicing://engines",
      title: "Invoicing",
      snippet: "Quotes, invoices and Factur-X (EN 16931) e-invoices.",
      suggestedBindingName: "INVOICING",
      tsType: "InvoicingSession",
    };
  }

  /** Returns the agent-facing InvoicingSession declarations. */
  async getTypeScriptTypes(): Promise<string> {
    return TYPES_CODE;
  }

  /** Reports that Invoicing has no actions. */
  async getAutoApprovableActions(): Promise<ActionKind[]> {
    return [];
  }

  /** Opens a session; it reads nothing from outside, so the queue is not kept. */
  async startSession(_approvalQueue: RpcStub<ApprovalQueue>): Promise<InvoicingSession> {
    return new InvoicingSessionImpl();
  }

  /** Returns no catalog: the binding's types say everything there is to know. */
  async getAgentCatalog(): Promise<AgentCatalog | null> {
    return null;
  }

  /** Admits every collaborator: results derive only from the caller's own input. */
  async addObserver(_id: string, _user: Fetcher<GatekeeperUserVerifier>): Promise<void> {}

  /** Removes a collaborator; no observer state is kept. */
  async removeObserver(_id: string): Promise<void> {}

  /** Allows every observer: nothing external is ever read. */
  async verifyObserverAccess(
    observers: { id: string; verifier: Fetcher<GatekeeperUserVerifier> }[],
    _subresources: string[],
  ): Promise<{ allowedObserverIds: string[] }> {
    return { allowedObserverIds: observers.map((observer) => observer.id) };
  }

  /** Reports no historical requirements: the binding never observed external data. */
  async getHistoricalSubresources(): Promise<string[]> {
    return [];
  }

  applyAction(_action: number): Promise<void> {
    throw new Error("Invoicing implements no actions.");
  }

  rejectAction(_action: number): Promise<void> {
    throw new Error("Invoicing implements no actions.");
  }

  revertAction(
    _action: number,
  ): Promise<void | { message?: string; canRetry?: boolean; restart?: boolean }> {
    throw new Error("Invoicing implements no actions.");
  }
}

@validateRpc()
export class InvoicingAccount extends WorkerEntrypoint<Cloudflare.Env> implements GatekeeperUser {
  /** Describes the account: an agent singleton and no management UI. */
  async describe(): Promise<AccountDescription> {
    return { displayName: "Invoicing", avatar: INVOICING_ICON, singleton: { tsType: "InvoicingSession" } };
  }

  /** Returns the workspace facet class. */
  async getSingletonGatekeeperClass(): Promise<DurableObjectClass<Gatekeeper<InvoicingSession>>> {
    return this.ctx.exports.InvoicingGatekeeper({});
  }

  /** Returns no URL-addressed resources. */
  async getSupportedResources(): Promise<SupportedResource[]> {
    return [];
  }

  getGatekeeperClassFor(_url: string): never {
    throw new Error("Invoicing has no URL-addressed resources.");
  }

  startResourceConfigurator(_resourceUrlPattern: string): Promise<ResourceConfiguratorFrame> {
    throw new Error("Invoicing has no URL-addressed resources.");
  }

  /** Confirms there are no resource scopes to grant. */
  async ensureResources(_resourceUrlPatterns: string[]): Promise<{ url?: string }> {
    return {};
  }

  /** Nothing to revoke: the account holds no credentials and no state. */
  async revoke(): Promise<void> {}

  reconnect(): Promise<{ url: string }> {
    throw new Error("Invoicing has no connect flow.");
  }

  commitReconnect(_stageId: string): Promise<void> {
    throw new Error("Invoicing has no connect flow.");
  }

  /** Returns no authentication identity. */
  async getAuthenticatedEmail(): Promise<string | null> {
    return null;
  }

  /** Mints the trivial verifier that goes with admitting every observer. */
  @skipRpcValidation()
  async getVerifier(): Promise<Fetcher<GatekeeperUserVerifier>> {
    return this.ctx.exports.InvoicingVerifier({});
  }
}

@validateRpc()
export class InvoicingVerifier extends WorkerEntrypoint<Cloudflare.Env> implements GatekeeperUserVerifier {
  verify(): void {}
}

@validateRpc()
export class GatekeeperVendor extends WorkerEntrypoint<Cloudflare.Env> {
  /** Describes the auto-provisioned Invoicing vendor. */
  async describe(): Promise<VendorDescription> {
    return {
      displayName: "Invoicing",
      url: "https://fnfe-mpe.org/factur-x/",
      logo: INVOICING_ICON,
      tagline: "Quotes, invoices and Factur-X e-invoices",
      description:
        "Let the agent and gadgets compute totals, render quotes and invoices as PDF, and produce, read and verify Factur-X (EN 16931) e-invoices.",
      autoProvisionsAccount: true,
      providesAuth: false,
    };
  }

  /** The version tag of this Worker's running version, for the deployment's admins. */
  async versionTag(): Promise<string | undefined> {
    return workerVersionTag(this.env);
  }

  /** Mints a new account. All accounts are alike: none holds credentials or state. */
  @skipRpcValidation()
  async createAccount(): Promise<Fetcher<GatekeeperUser>> {
    return this.ctx.exports.InvoicingAccount({});
  }

  connectAccount(
    _callback: Fetcher<GatekeeperConnectCallback>,
    _options?: GatekeeperConnectOptions,
  ): Promise<{ url: string }> {
    throw new Error("Invoicing is auto-provisioned and has no connect flow.");
  }

  /** Returns no URL-addressed resources. */
  async getSupportedResources(_options?: { userId?: string }): Promise<SupportedResource[]> {
    return [];
  }

  /** Returns the agent-facing InvoicingSession declarations. */
  async getTypeScriptTypes(): Promise<string> {
    return TYPES_CODE;
  }
}

export default GatekeeperVendor;
