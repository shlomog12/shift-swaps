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

export type Destination =
  | { kind: 'known'; name: string; host: string }
  | { kind: 'local'; host: string }
  | { kind: 'unknown'; host: string };

const KNOWN: [RegExp, string][] = [
  [/(^|\.)claude\.(ai|com)$/, 'Claude'],
  [/(^|\.)anthropic\.com$/, 'Claude'],
  [/(^|\.)chatgpt\.com$/, 'ChatGPT'],
  [/(^|\.)openai\.com$/, 'ChatGPT'],
  [/(^|\.)gemini\.google\.com$/, 'Gemini'],
];

/**
 * Where approving sends the access: the host of the redirect address, and the assistant it belongs to when
 * it is a known one. Any app can register under any name, so the address is what tells a real assistant
 * from one that only calls itself so.
 */
export function destination(redirectUri: string): Destination {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return { kind: 'unknown', host: redirectUri };
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return { kind: 'local', host: url.host };
  const known = KNOWN.find(([pattern]) => pattern.test(host));
  if (known && url.protocol === 'https:') return { kind: 'known', name: known[1], host };
  return { kind: 'unknown', host: url.host };
}
