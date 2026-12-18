import { createClient } from "@/lib/supabase/server";

/**
 * Microsoft refused the saved sign-in: the refresh token has expired or been
 * revoked (`invalid_grant`), or the app's own credentials were rejected
 * (`invalid_client`, e.g. an expired client secret). Either way nothing can
 * reach To Do until the user reconnects, or the secret is renewed.
 */
export class MicrosoftAuthError extends Error {
  constructor(readonly code: string) {
    super(`Microsoft refused the saved sign-in (${code})`);
    this.name = "MicrosoftAuthError";
  }
}

// Null when the user has never connected Microsoft. Throws when there is a
// saved sign-in that no longer works: returning null there used to make a dead
// connection look like an empty task list, and every sync fail silently.
export async function getAccessToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  // Get the stored refresh token
  const { data, error } = await supabase
    .from("microsoft_tokens")
    .select("refresh_token")
    .eq("user_id", user.id)
    .single();

  if (error || !data?.refresh_token) return null;

  // Exchange refresh token for a fresh access token
  const res = await fetch(
    "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.MICROSOFT_CLIENT_ID!,
        client_secret: process.env.MICROSOFT_CLIENT_SECRET!,
        refresh_token: data.refresh_token,
        grant_type: "refresh_token",
        scope: "Tasks.ReadWrite offline_access",
      }),
    }
  );

  const tokens = await res.json().catch(() => ({}));
  if (!res.ok || !tokens.access_token) {
    const code: string = tokens.error ?? `http_${res.status}`;
    // The description says which (expired, revoked, bad secret); it carries
    // no secrets of its own.
    console.error("[getAccessToken] refresh refused:", code, tokens.error_description);
    if (res.status === 400 || res.status === 401) throw new MicrosoftAuthError(code);
    throw new Error(`Microsoft token endpoint responded ${res.status} (${code})`);
  }

  // Save the new refresh token (Microsoft rotates it each time)
  if (tokens.refresh_token) {
    await supabase
      .from("microsoft_tokens")
      .update({ refresh_token: tokens.refresh_token, updated_at: new Date().toISOString() })
      .eq("user_id", user.id);
  }

  return tokens.access_token;
}
