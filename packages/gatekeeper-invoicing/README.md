# Invoicing gatekeeper

Auto-provisioned and ambient: every workspace gets an `INVOICING` binding (`InvoicingSession`, see `src/types.d.ts`) over
the Aphrody Auto engines. Totals, PDF rendering, and Factur-X (EN 16931 CII XML in PDF/A-3b) generation, extraction and
verification all run in this Worker. They come from the Rust crate `aphrody-auto` (aphrody-labs/apps `crates/auto`),
released as the npm tarball `auto-wasm-<version>.tgz` by the epoch release pipeline and imported as a compiled
WebAssembly module. Nothing is read from or sent to a third party, so the gatekeeper records no observations and has no
actions.

To bump the engines, release a new `aphrody-auto` version (`just release auto` then `just publish auto` in the epoch) and
point `package.json` at the new tarball.
