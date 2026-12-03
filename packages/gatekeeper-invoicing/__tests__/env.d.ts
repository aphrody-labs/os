/// <reference types="@cloudflare/vitest-plugin/types" />

import type { InvoicingGatekeeper } from "../src/worker.js";

declare global {
  namespace Cloudflare {
    interface Env {
      // Declared only in vitest.config.ts; production reaches this class through facets.
      INVOICING_GATEKEEPER: DurableObjectNamespace<InvoicingGatekeeper>;
    }
  }
}
