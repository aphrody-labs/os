// Auto's own API (auto.aphrody.com): the device sign-in of its Better Auth server, then the session
// routes and the MCP endpoint. Only those routes are here; their shapes are the ones the extension
// reads (extension/aphrody/src/lib/auto.ts) and Auto's MCP server answers (core/src/services/agent.ts).

/** A device sign-in the person approves in a browser that is signed in to Auto. */
export type AutoDeviceStart = {
  device_code: string;
  user_code: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
};

/** The signed-in person, as Auto's session route describes them. */
export type AutoMe = { id: string; email: string; name: string };

/** One MCP tool Auto serves: its name, what it does and the JSON schema of its arguments. */
export type AutoTool = { name: string; description?: string; inputSchema?: Record<string, unknown> };

/** A failed call. `status` is the HTTP status; `code` is the OAuth or service error code when it has one. */
export class AutoCloudError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, detail: string) {
    super(detail || `Auto answered ${status}`);
    this.name = "AutoCloudError";
    this.status = status;
    this.code = code;
  }
}

async function request(base: string, token: string | null, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${base}${path}`, { ...init, headers, redirect: "error" });
  if (response.ok) return response;
  const body = (await response.json().catch(() => ({}))) as { error?: unknown; message?: unknown };
  throw new AutoCloudError(
    response.status,
    typeof body.error === "string" ? body.error : "unknown",
    typeof body.message === "string" ? body.message : "",
  );
}

/** Starts a device sign-in for `clientId`, which Auto's device plugin accepts for any client. */
export async function startDeviceSignIn(base: string, clientId: string): Promise<AutoDeviceStart> {
  const response = await request(base, null, "/api/auth/device/code", {
    method: "POST",
    body: JSON.stringify({ client_id: clientId }),
  });
  return (await response.json()) as AutoDeviceStart;
}

/** One poll of the sign-in, with the RFC 8628 outcomes the device grant defines. */
export async function pollDeviceSignIn(
  base: string,
  clientId: string,
  deviceCode: string,
): Promise<{ state: "token"; token: string } | { state: "pending" } | { state: "expired" } | { state: "denied" }> {
  try {
    const response = await request(base, null, "/api/auth/device/token", {
      method: "POST",
      body: JSON.stringify({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: deviceCode,
        client_id: clientId,
      }),
    });
    const body = (await response.json()) as { access_token?: unknown };
    if (typeof body.access_token !== "string" || !body.access_token) throw new Error("Auto approved the sign-in but sent no session");
    return { state: "token", token: body.access_token };
  } catch (error) {
    if (error instanceof AutoCloudError) {
      if (error.code === "authorization_pending" || error.code === "slow_down") return { state: "pending" };
      if (error.code === "expired_token") return { state: "expired" };
      if (error.code === "access_denied") return { state: "denied" };
    }
    throw error;
  }
}

/** The `/api/*` and `/mcp` routes for one signed-in session. A refused token surfaces with status 401. */
export class AutoCloud {
  readonly #base: string;
  readonly #token: string;

  constructor(base: string, token: string) {
    this.#base = base;
    this.#token = token;
  }

  /** The session's person. */
  async me(): Promise<AutoMe> {
    const response = await request(this.#base, this.#token, "/api/auth/get-session");
    const body = (await response.json()) as { user?: AutoMe } | null;
    if (!body?.user) throw new AutoCloudError(401, "unauthenticated", "Auto returned no session");
    return body.user;
  }

  /** Auto's MCP tools, as its `tools/list` answers them. */
  async tools(): Promise<AutoTool[]> {
    const result = await this.#mcp("tools/list", {});
    return (result as { tools: AutoTool[] }).tools;
  }

  /** Runs one MCP tool. The answer is the tool's own result, with `isError` when the tool refused. */
  callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.#mcp("tools/call", { name, arguments: args });
  }

  async #mcp(method: string, params: Record<string, unknown>): Promise<unknown> {
    const response = await request(this.#base, this.#token, "/mcp", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
    if (body.error) throw new AutoCloudError(502, "mcp", body.error.message ?? "Auto's MCP refused the call");
    return body.result;
  }
}

/** Ends the session. Better Auth answers 200 to an unknown token. */
export async function signOut(base: string, token: string): Promise<void> {
  await request(base, token, "/api/auth/sign-out", { method: "POST", body: "{}" });
}
