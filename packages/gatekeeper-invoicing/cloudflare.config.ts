import {
  CAPNWEB_VALIDATE_BUILD, OBSERVABILITY, defineGadgetsWorker, textModules,
  type DurableObjectMigration, type WranglerExtras,
} from "@gadgets/scripts/worker-config";

export default defineGadgetsWorker({
  name: "gatekeeper-invoicing",
  compatibilityFlags: ["allow_irrevocable_stub_storage"],
  entrypoint: ".wrangler/validate/src/worker.ts",
  observability: OBSERVABILITY,
  env: {},
});

export const wrangler = {
  build: CAPNWEB_VALIDATE_BUILD,
  rules: [
    // The engines (crate aphrody-auto) are imported as a compiled module: workerd compiles WebAssembly from nothing else.
    { type: "CompiledWasm", globs: ["**/*.wasm"], fallthrough: false },
    ...textModules(["**/*.txt"]),
  ],
} satisfies WranglerExtras;

/** The workspace facet is reached through ctx.exports; no binding is required. */
export const migrations: DurableObjectMigration[] = [
  { tag: "v1", new_sqlite_classes: ["InvoicingGatekeeper"] },
];
