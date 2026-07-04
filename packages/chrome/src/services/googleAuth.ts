import { createLogger } from "@telegram-search/shared";

const log = createLogger("google-auth");

export interface GoogleAccount {
  readonly email: string;
  readonly name: string;
  readonly picture?: string;
}

/**
 * Fetch an OAuth token using the client ID/scopes declared in manifest.json's
 * "oauth2" key. Non-interactive calls silently fail (resolve to no token)
 * when the user hasn't granted access yet — that's how sign-in state is
 * checked without prompting.
 */
export async function getAccessToken(interactive: boolean): Promise<string> {
  const { token } = await chrome.identity.getAuthToken({ interactive });
  if (!token) throw new Error("Google did not return an access token");
  return token;
}

export async function fetchAccount(token: string): Promise<GoogleAccount> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch Google account info (${res.status})`);

  const info = (await res.json()) as { email?: string; name?: string; picture?: string };
  if (!info.email) throw new Error("Google account response missing an email address");

  return {
    email: info.email,
    name: info.name ?? info.email,
    ...(info.picture !== undefined && { picture: info.picture }),
  };
}

/** Interactive sign-in — shows the account chooser/consent screen if needed. */
export async function signIn(): Promise<GoogleAccount> {
  const token = await getAccessToken(true);
  return fetchAccount(token);
}

/** Silently check whether a token is already cached, without prompting. */
export async function getCachedAccount(): Promise<GoogleAccount | null> {
  try {
    const token = await getAccessToken(false);
    return await fetchAccount(token);
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  let token: string | null = null;
  try {
    token = await getAccessToken(false);
  } catch {
    return; // nothing cached — already signed out
  }

  await chrome.identity.removeCachedAuthToken({ token }).catch(() => {});
  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: "POST",
    });
  } catch (err) {
    log.warn("Failed to revoke Google token server-side (removed from local cache regardless):", err);
  }
}
