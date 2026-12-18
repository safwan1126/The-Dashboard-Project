// Shared plumbing for the Microsoft Graph To Do calls.
//
// Graph pages its collections: a list of tasks comes back ten at a time with an
// `@odata.nextLink` to the rest. Reading only the first page silently loses
// every task after the tenth, which made newly added tasks vanish on reload and
// had the sync create them again in To Do on every pass. Everything here reads
// a collection to the end.

export const TODO_LISTS = "https://graph.microsoft.com/v1.0/me/todo/lists";
export const LIST_NAME = "LifeOS";

type Page<T> = { value?: T[]; "@odata.nextLink"?: string };

/** Every item in a Graph collection, following `@odata.nextLink` to the end. */
export async function graphGetAll<T>(url: string, accessToken: string): Promise<T[]> {
  const items: T[] = [];
  // The first request is exactly the one the app has always made. Adding `$top`
  // to ask for bigger pages coincided with the task list loading empty in
  // production, so the page size is left to Graph and the next links do the rest.
  let next: string | undefined = url;
  // A guard against a server that keeps handing back a next link.
  for (let page = 0; next && page < 50; page++) {
    const res: Response = await fetch(next, { headers: { Authorization: `Bearer ${accessToken}` } });
    // An error must not read as an empty collection: an empty list of lists
    // would have the sync create a second LifeOS list.
    if (!res.ok) throw new Error(`Graph ${res.status} for ${next.split("?")[0]}`);
    const body: Page<T> = await res.json();
    items.push(...(body.value ?? []));
    next = body["@odata.nextLink"];
  }
  return items;
}

/** The id of the LifeOS list in To Do, or null if it has not been created yet. */
export async function findListId(accessToken: string): Promise<string | null> {
  const lists = await graphGetAll<{ id: string; displayName: string }>(TODO_LISTS, accessToken);
  return lists.find((l) => l.displayName === LIST_NAME)?.id ?? null;
}
