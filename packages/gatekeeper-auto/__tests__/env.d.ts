/// <reference types="@cloudflare/vitest-plugin/types" />

import type { AutoAccount } from "../src/auto-account.js";

declare global {
  namespace Cloudflare {
    interface Env {
      // Declared only in vitest.config.ts; production reaches this class through ctx.exports.
      AUTO_ACCOUNT: DurableObjectNamespace<AutoAccount>;
    }
  }
}
