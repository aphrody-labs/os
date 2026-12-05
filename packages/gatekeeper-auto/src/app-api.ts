// The interface of this gatekeeper's management app `ui`, the capability getGatekeeperApp("auto")
// returns. `bun run cf-os api` types `get-gatekeeper-app auto ui ...` by it: its generator
// (packages/api-schema/scripts/generate.ts) reads every gatekeeper's `src/app-api.ts` for `AppApi`.
export type { AutoAppApi as AppApi } from "./app-types.js";
