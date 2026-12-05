// The interface of this gatekeeper's app UI: the capability the Auto page in Connections drives. It
// shows the signed-in person and Auto's MCP tools, and runs one of them at the person's own request.

import type { AutoMe, AutoTool } from "./auto-cloud";

export type { AutoMe, AutoTool };

/** The Auto page's capability. Every call runs as the signed-in person. */
export interface AutoAppApi {
  /** The signed-in person. */
  me(): Promise<AutoMe>;
  /** The MCP tools Auto serves, with their argument schemas. */
  tools(): Promise<AutoTool[]>;
  /** Runs one tool with `args`, as Auto's MCP `tools/call` answers it. */
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}
