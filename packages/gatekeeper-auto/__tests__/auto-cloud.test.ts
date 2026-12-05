import { afterEach, describe, expect, it, vi } from "vitest";
import { AutoCloud, AutoCloudError, pollDeviceSignIn, startDeviceSignIn } from "../src/auto-cloud";

const BASE = "https://auto.example.test";

/** Serves `body` with `status` for the next fetch and returns the requests it saw. */
function answer(status: number, body: unknown) {
  const seen: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  });
  return seen;
}

afterEach(() => vi.unstubAllGlobals());

describe("Auto device sign-in", () => {
  it("starts a sign-in with the client id and returns the verification page and code", async () => {
    const seen = answer(200, {
      device_code: "d".repeat(64),
      user_code: "BCDF-GHJK",
      verification_uri_complete: `${BASE}/device?user_code=BCDF-GHJK`,
      expires_in: 600,
      interval: 5,
    });
    const start = await startDeviceSignIn(BASE, "aphrody-os");
    expect(start.user_code).toBe("BCDF-GHJK");
    expect(seen[0].url).toBe(`${BASE}/api/auth/device/code`);
    expect(JSON.parse(String(seen[0].init?.body))).toEqual({ client_id: "aphrody-os" });
  });

  it("maps the RFC 8628 outcomes and returns the session once approved", async () => {
    answer(400, { error: "authorization_pending" });
    expect(await pollDeviceSignIn(BASE, "aphrody-os", "code")).toEqual({ state: "pending" });
    answer(400, { error: "slow_down" });
    expect(await pollDeviceSignIn(BASE, "aphrody-os", "code")).toEqual({ state: "pending" });
    answer(400, { error: "expired_token" });
    expect(await pollDeviceSignIn(BASE, "aphrody-os", "code")).toEqual({ state: "expired" });
    answer(400, { error: "access_denied" });
    expect(await pollDeviceSignIn(BASE, "aphrody-os", "code")).toEqual({ state: "denied" });

    const seen = answer(200, { access_token: "session-token" });
    expect(await pollDeviceSignIn(BASE, "aphrody-os", "code")).toEqual({ state: "token", token: "session-token" });
    expect(JSON.parse(String(seen[0].init?.body))).toEqual({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: "code",
      client_id: "aphrody-os",
    });
  });
});

describe("AutoCloud", () => {
  it("reads the session's person from the session route with the bearer token", async () => {
    const seen = answer(200, { session: {}, user: { id: "u1", email: "ada@example.test", name: "Ada" } });
    const me = await new AutoCloud(BASE, "session-token").me();
    expect(me.email).toBe("ada@example.test");
    expect(seen[0].url).toBe(`${BASE}/api/auth/get-session`);
    expect(new Headers(seen[0].init?.headers).get("authorization")).toBe("Bearer session-token");
  });

  it("lists MCP tools and runs one through tools/call", async () => {
    const seen = answer(200, { jsonrpc: "2.0", id: 1, result: { tools: [{ name: "list_documents" }] } });
    const tools = await new AutoCloud(BASE, "t").tools();
    expect(tools).toEqual([{ name: "list_documents" }]);
    expect(seen[0].url).toBe(`${BASE}/mcp`);
    expect(JSON.parse(String(seen[0].init?.body))).toMatchObject({ method: "tools/list" });

    const called = answer(200, { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "[]" }] } });
    await new AutoCloud(BASE, "t").callTool("list_documents", { limit: 5 });
    expect(JSON.parse(String(called[0].init?.body))).toMatchObject({
      method: "tools/call",
      params: { name: "list_documents", arguments: { limit: 5 } },
    });
  });

  it("reports a refused session with its status", async () => {
    answer(401, { error: "unauthorized", message: "Unauthorized" });
    const error = await new AutoCloud(BASE, "stale").me().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AutoCloudError);
    expect((error as AutoCloudError).status).toBe(401);
  });
});
