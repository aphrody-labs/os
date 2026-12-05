import { createObservabilityContext } from "@gadgets/observability/observability-context";

/** Observability fields emitted by the Craft gatekeeper. */
export type CraftObservabilityFields = {
  vendorId: string;
};

/** Ambient observability fields for one Craft gatekeeper operation. */
export const obsContext = createObservabilityContext<CraftObservabilityFields>();
