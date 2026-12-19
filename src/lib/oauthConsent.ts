// An assistant (an MCP client such as Claude or ChatGPT) asking for access to the roster sends the user to
// the app with ?authorization_id=… (through public/oauth/consent/). Signing in with Google comes back
// without the query, so the request is kept for this tab until the user approves or denies it.

const KEY = 'oauth-authorization-id';

function takeFromAddress(): void {
  const url = new URL(window.location.href);
  const id = url.searchParams.get('authorization_id');
  if (!id) return;
  url.searchParams.delete('authorization_id');
  window.history.replaceState(null, '', url.toString());
  sessionStorage.setItem(KEY, id);
}

// Taken off the address as soon as the app loads, before signing in can drop it.
if (typeof window !== 'undefined') takeFromAddress();

/** The authorization request waiting for the user's decision, if any. */
export function pendingAuthorization(): string | null {
  return sessionStorage.getItem(KEY);
}

export function clearPendingAuthorization(): void {
  sessionStorage.removeItem(KEY);
}
