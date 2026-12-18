import { getAccessToken } from "./getAccessToken";
import { TODO_LISTS, findListId, graphGetAll } from "./graph";
import type { RemoteTask } from "./types";

export type { RemoteTask };

type MsTask = { id: string; title: string; status: string };

export async function fetchMicrosoftTasks(): Promise<RemoteTask[]> {
  const accessToken = await getAccessToken();
  if (!accessToken) return [];

  const listId = await findListId(accessToken);
  if (!listId) return [];

  // Every task in the list, not just the first page of ten.
  const tasks = await graphGetAll<MsTask>(`${TODO_LISTS}/${listId}/tasks`, accessToken);
  return tasks.map((t) => ({
    id: t.id,
    name: t.title,
    done: t.status === "completed",
  }));
}
