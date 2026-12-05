// Craft's cloud service (the `craft-cloud` Worker, craft.aphrody.app): the desktop device sign-in and
// the `/api/v1` file routes. Only the routes this gatekeeper calls are here. The shapes are those the
// service's Rust types serialize, so a field change there is a change here.

/** One file or folder, as `/api/v1/files` lists it. `id` is the handle the other routes take. */
export type CraftEntry = {
  id: string;
  room: string;
  name: string;
  path: string;
  kind: "file" | "folder";
  size: number | null;
  modified: string | null;
  mime: string | null;
  etag: string | null;
  writable: boolean;
  shared_by: string | null;
};

/** The signed-in person, as `/api/v1/me` describes them. */
export type CraftMe = {
  id: string;
  display: string;
  email: string | null;
  apps: string[];
};

/** A device sign-in the person approves in a browser: a secret to poll with and a page to show them. */
export type CraftDeviceStart = {
  device_code: string;
  verify_url: string;
  expires_in: number;
  interval: number;
};

/** A failed call. `status` is the HTTP status; `code` is the service's own error code. */
export class CraftCloudError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, detail: string) {
    super(detail || `Craft answered ${status}`);
    this.name = "CraftCloudError";
    this.status = status;
    this.code = code;
  }
}

/** Reads a failed answer's `{code, detail}` body; anything else becomes the bare status. */
async function failure(response: Response): Promise<CraftCloudError> {
  const body = (await response.json().catch(() => ({}))) as { code?: unknown; detail?: unknown };
  return new CraftCloudError(
    response.status,
    typeof body.code === "string" ? body.code : "unknown",
    typeof body.detail === "string" ? body.detail : "",
  );
}

async function request(base: string, token: string | null, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${base}${path}`, { ...init, headers, redirect: "error" });
  if (!response.ok) throw await failure(response);
  return response;
}

/** Starts a desktop sign-in. The person approves `verify_url` in a browser that Craft's Access signs in. */
export async function startDeviceSignIn(base: string): Promise<CraftDeviceStart> {
  const response = await request(base, null, "/auth/device/start", { method: "POST" });
  return (await response.json()) as CraftDeviceStart;
}

/**
 * One poll of the sign-in. `token` is the session once the person approved; `pending` means they have
 * not yet; `expired` means the code is gone and the sign-in must start again.
 */
export async function pollDeviceSignIn(
  base: string,
  deviceCode: string,
): Promise<{ state: "token"; token: string } | { state: "pending" } | { state: "expired" }> {
  try {
    const response = await request(base, null, "/auth/device/poll", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ device_code: deviceCode }),
    });
    const body = (await response.json()) as { token?: unknown };
    if (typeof body.token !== "string" || !body.token) throw new Error("Craft approved the sign-in but sent no session");
    return { state: "token", token: body.token };
  } catch (error) {
    if (error instanceof CraftCloudError && error.code === "authorization_pending") return { state: "pending" };
    if (error instanceof CraftCloudError && error.code === "expired_token") return { state: "expired" };
    throw error;
  }
}

/** Ends a session. Idempotent on the service's side. */
export async function endSession(base: string, token: string): Promise<void> {
  await request(base, token, "/auth/logout", { method: "POST" });
}

/**
 * The `/api/v1` routes for one signed-in session. Every call carries the session's bearer token; a
 * refused token surfaces as a `CraftCloudError` with status 401.
 */
export class CraftCloud {
  readonly #base: string;
  readonly #token: string;

  constructor(base: string, token: string) {
    this.#base = base;
    this.#token = token;
  }

  #api(path: string, init?: RequestInit): Promise<Response> {
    return request(this.#base, this.#token, `/api/v1${path}`, init);
  }

  me(): Promise<CraftMe> {
    return this.#api("/me").then((r) => r.json() as Promise<CraftMe>);
  }

  apps(): Promise<string[]> {
    return this.#api("/apps").then((r) => r.json() as Promise<string[]>);
  }

  list(folder: string): Promise<CraftEntry[]> {
    return this.#api(`/files?${new URLSearchParams({ path: folder })}`).then((r) => r.json() as Promise<CraftEntry[]>);
  }

  stat(id: string): Promise<CraftEntry> {
    return this.#api(`/files/meta?${new URLSearchParams({ id })}`).then((r) => r.json() as Promise<CraftEntry>);
  }

  async read(id: string): Promise<Uint8Array> {
    const response = await this.#api(`/files/content?${new URLSearchParams({ id })}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  /** Replaces a file's content. `ifMatch` is the etag the caller last saw; the service refuses a newer one. */
  write(id: string, bytes: Uint8Array, ifMatch?: string): Promise<CraftEntry> {
    const query = new URLSearchParams({ id, ...(ifMatch ? { if_match: ifMatch } : {}) });
    return this.#api(`/files/content?${query}`, { method: "PUT", body: new Blob([bytes as Uint8Array<ArrayBuffer>]) }).then((r) => r.json() as Promise<CraftEntry>);
  }

  /** Creates a file named `name` in `folder`. */
  create(folder: string, name: string, bytes: Uint8Array): Promise<CraftEntry> {
    const query = new URLSearchParams({ folder, name });
    return this.#api(`/files/new?${query}`, { method: "POST", body: new Blob([bytes as Uint8Array<ArrayBuffer>]) }).then((r) => r.json() as Promise<CraftEntry>);
  }
}
