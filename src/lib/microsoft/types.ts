// Shared Microsoft To Do types. Kept in their own module so client components
// can import them without pulling in the server-only fetching code.

export type RemoteTask = { id: string; name: string; done: boolean };

/**
 * The `error` a task load or sync reports when Microsoft refused the saved
 * sign-in, so the dashboard asks the user to reconnect.
 */
export const REAUTH = "microsoft_reauth";
