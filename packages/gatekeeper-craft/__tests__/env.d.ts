/// <reference types="@cloudflare/vitest-plugin/types" />

import type { CraftAccount } from "../src/craft-account.js";

declare global {
  namespace Cloudflare {
    interface Env {
      // Declared only in vitest.config.ts; production reaches this class through ctx.exports.
      CRAFT_ACCOUNT: DurableObjectNamespace<CraftAccount>;
    }
  }
}
