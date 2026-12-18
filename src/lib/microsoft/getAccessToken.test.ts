import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A saved refresh token, or none, for the signed-in user.
let savedToken: string | null = "refresh-1";
const update = vi.fn(() => ({ eq: async () => ({ error: null }) }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () =>
            savedToken ? { data: { refresh_token: savedToken }, error: null } : { data: null, error: { code: "PGRST116" } },
        }),
      }),
      update,
    }),
  }),
}));

import { MicrosoftAuthError, getAccessToken } from "./getAccessToken";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  savedToken = "refresh-1";
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  update.mockClear();
});

describe("getAccessToken", () => {
  it("is null when Microsoft was never connected", async () => {
    savedToken = null;
    vi.stubGlobal("fetch", vi.fn());
    expect(await getAccessToken()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns a fresh access token and saves the rotated refresh token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ access_token: "access-1", refresh_token: "refresh-2" })));
    expect(await getAccessToken()).toBe("access-1");
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ refresh_token: "refresh-2" }));
  });

  it("says so when Microsoft refuses the saved sign-in, rather than pretend it isn't there", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "invalid_grant", error_description: "expired" }, 400)));
    const err = await getAccessToken().catch((e) => e);
    expect(err).toBeInstanceOf(MicrosoftAuthError);
    expect(err.code).toBe("invalid_grant");
  });

  it("treats a rejected app secret the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "invalid_client" }, 401)));
    await expect(getAccessToken()).rejects.toBeInstanceOf(MicrosoftAuthError);
  });

  it("keeps an outage at Microsoft apart from a refused sign-in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "temporarily_unavailable" }, 503)));
    const err = await getAccessToken().catch((e) => e);
    expect(err).not.toBeInstanceOf(MicrosoftAuthError);
    expect(err.message).toContain("503");
  });
});
