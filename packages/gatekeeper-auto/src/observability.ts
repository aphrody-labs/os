import { createObservabilityContext } from "@gadgets/observability/observability-context";

/** Observability fields emitted by the Auto gatekeeper. */
export type AutoObservabilityFields = {
  vendorId: string;
};

/** Ambient observability fields for one Auto gatekeeper operation. */
export const obsContext = createObservabilityContext<AutoObservabilityFields>();
