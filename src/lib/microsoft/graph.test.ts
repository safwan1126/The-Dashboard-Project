import { afterEach, describe, expect, it, vi } from "vitest";
import { findListId, graphGetAll } from "./graph";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("graphGetAll", () => {
  it("follows the next link until the collection ends", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("skiptoken=2")
        ? json({ value: [{ id: "c" }] })
        : json({ value: [{ id: "a" }, { id: "b" }], "@odata.nextLink": "https://graph/tasks?skiptoken=2" })
    );
    vi.stubGlobal("fetch", fetchMock);

    const items = await graphGetAll<{ id: string }>("https://graph/tasks", "token");

    expect(items.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // The first request is the URL as given, with no page size added; the next
    // link is used as given too.
    expect(fetchMock.mock.calls[0][0]).toBe("https://graph/tasks");
    expect(fetchMock.mock.calls[1][0]).toBe("https://graph/tasks?skiptoken=2");
  });

  it("fails on an error rather than reading it as an empty collection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "InvalidAuthenticationToken" } }, 401)));
    await expect(graphGetAll("https://graph/lists", "token")).rejects.toThrow("Graph 401");
  });
});

describe("findListId", () => {
  it("finds the LifeOS list past the first page", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("page=2")
        ? json({ value: [{ id: "life", displayName: "LifeOS" }] })
        : json({ value: [{ id: "x", displayName: "Groceries" }], "@odata.nextLink": "https://graph/lists?page=2" })
    ));
    expect(await findListId("token")).toBe("life");
  });

  it("is null when there is no LifeOS list yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ value: [{ id: "x", displayName: "Groceries" }] })));
    expect(await findListId("token")).toBeNull();
  });
});
