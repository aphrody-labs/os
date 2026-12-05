import { Field, h, Section, type ConfiguratorUISpec } from "@gadgets/configurator-ui";
import type { AutoAccountConfiguratorRpc, AutoAccountConfiguratorValues } from "./account-configurator-types";

// The whole account is the one resource: once the person has connected it, its resource URL is fixed
// by the deployment, so the frame only confirms what is being connected and reports readiness.

export default {
  initial: { confirmed: "yes" },

  isReady() {
    return true;
  },

  resourceUrl({ ui }) {
    return ui.resourceUrl();
  },

  render() {
    return <Section>
      <Field
        label="Whole-account access"
        description="This connection gives access to your Auto tools, through the Auto page in Connections.">
      </Field>
    </Section>;
  },
} satisfies ConfiguratorUISpec<AutoAccountConfiguratorRpc, AutoAccountConfiguratorValues>;
