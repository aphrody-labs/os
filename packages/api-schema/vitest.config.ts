import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["__tests__/*.test.ts"],
    environment: "node",
    // shortcut: extract tests build TypeScript programs and take 5-9s under parallel load, so the 5s default flakes; upgrade by caching the program per fixture.
    testTimeout: 30_000,
  },
});
