import { afterEach, describe, expect, it, vi } from "vitest";
import { CraftCloud, CraftCloudError, pollDeviceSignIn, startDeviceSignIn } from "../src/craft-cloud";

const BASE = "https://craft.example.test";

/** Serves `body` with `status` for the next fetch and returns the request it saw. */
function answer(status: number, body: unknown) {
  const seen: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  });
  return seen;
}

afterEach(() => vi.unstubAllGlobals());

describe("Craft device sign-in", () => {
  it("starts a sign-in on the device route and returns the code and the page to approve it on", async () => {
    const seen = answer(200, { device_code: "d".repeat(64), verify_url: `${BASE}/device?code=BCDF-GHJK`, expires_in: 600, interval: 5 });
    const start = await startDeviceSignIn(BASE);
    expect(start.verify_url).toBe(`${BASE}/device?code=BCDF-GHJK`);
    expect(seen[0].url).toBe(`${BASE}/auth/device/start`);
    expect(seen[0].init?.method).toBe("POST");
  });

  it("maps the pending and expired answers, and returns the session once approved", async () => {
    answer(400, { code: "authorization_pending", detail: "approve the sign-in in the browser" });
    expect(await pollDeviceSignIn(BASE, "code")).toEqual({ state: "pending" });

    answer(400, { code: "expired_token", detail: "start the sign-in again" });
    expect(await pollDeviceSignIn(BASE, "code")).toEqual({ state: "expired" });

    const seen = answer(200, { token: "session-token" });
    expect(await pollDeviceSignIn(BASE, "code")).toEqual({ state: "token", token: "session-token" });
    expect(JSON.parse(String(seen[0].init?.body))).toEqual({ device_code: "code" });
  });

  it("rethrows other refusals rather than treating them as pending", async () => {
    answer(429, { code: "rate_limited", detail: "too many sign-in attempts" });
    await expect(pollDeviceSignIn(BASE, "code")).rejects.toBeInstanceOf(CraftCloudError);
  });
});

describe("CraftCloud", () => {
  it("sends the session as a bearer token and never follows a redirect with it", async () => {
    const seen = answer(200, { id: "u1", display: "Ada", email: null, apps: ["sheet"] });
    const me = await new CraftCloud(BASE, "session-token").me();
    expect(me.display).toBe("Ada");
    expect(seen[0].url).toBe(`${BASE}/api/v1/me`);
    expect(new Headers(seen[0].init?.headers).get("authorization")).toBe("Bearer session-token");
    expect(seen[0].init?.redirect).toBe("error");
  });

  it("encodes folder and id parameters", async () => {
    const seen = answer(200, []);
    await new CraftCloud(BASE, "t").list("My Docs/2026 & more");
    expect(seen[0].url).toBe(`${BASE}/api/v1/files?path=My+Docs%2F2026+%26+more`);
  });

  it("reports a refused session with its status and code", async () => {
    answer(401, { code: "unauthenticated", detail: "sign in again" });
    const error = await new CraftCloud(BASE, "stale").apps().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CraftCloudError);
    expect((error as CraftCloudError).status).toBe(401);
    expect((error as CraftCloudError).code).toBe("unauthenticated");
  });
});
