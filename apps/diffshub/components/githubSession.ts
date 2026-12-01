import { type OAuthTokenGrant, parseGrantRecord } from '@/lib/githubOAuthGrant';
import { type PlainFetch } from '@/lib/plainFetch';
import { readStoredJSON, writeStoredJSON } from '@/lib/storedJSON';
import { isSealedToken } from '@/lib/tokenEnvelope';
import { syncTokenPresenceCookie } from '@/lib/tokenPresenceCookie';

// Browser-side storage for the viewer's GitHub credentials, and the refresh
// logic that keeps an expiring one alive.
//
// Two localStorage entries:
//   - the token slot holds the access credential: either a bare GitHub token
//     when encryption is disabled or a server-sealed envelope when it is
//     required. Every request reader in the app looks only at this slot, so
//     the auth method is invisible to the rest of the code.
//   - the session slot exists only for GitHub App sign-ins with token
//     expiration enabled. It holds the refresh token and the absolute expiry
//     times, anchored to this browser's clock when the grant arrived. PATs and
//     non-expiring apps never write it, and refreshGitHubSessionIfNeeded is a
//     no-op without it.
//
// The token slot is exposed as an external store (subscribe + snapshot) so
// React consumers see every write — a refresh, a sign-out in another tab, a
// pasted PAT — through useSyncExternalStore rather than each keeping a copy.

const GITHUB_TOKEN_STORAGE_KEY = 'diffshub.github.token';
const GITHUB_SESSION_STORAGE_KEY = 'diffshub.github.session';
// Set when credentials are cleared because they stopped working (rather than
// by the viewer signing out), so the login gate can send a viewer who was
// already signed in straight back through GitHub instead of the /login page.
const GITHUB_REAUTH_STORAGE_KEY = 'diffshub.github.reauth';

// Fired on window after every storage write. The native `storage` event only
// reaches *other* tabs; this covers the same one.
export const GITHUB_TOKEN_CHANGE_EVENT = 'diffshub:github-token-change';

export interface StoredGitHubSession {
  // Epoch ms after which the access token no longer works.
  expiresAt?: number;
  refreshToken?: string;
  // Epoch ms after which the refresh token itself is dead.
  refreshTokenExpiresAt?: number;
}

// Synchronous read of the stored token, for callers that need the answer
// outside React (fetch helpers, the require-login gate).
export function readStoredGitHubToken(): string {
  try {
    return (
      globalThis.window?.localStorage.getItem(GITHUB_TOKEN_STORAGE_KEY) ?? ''
    );
  } catch {
    return '';
  }
}

// The stored token for fetch helpers that take one, or undefined when none
// is saved (an anonymous request).
export function storedGitHubToken(): string | undefined {
  const token = readStoredGitHubToken();
  return token === '' ? undefined : token;
}

// The stored token as request headers: a Bearer Authorization header when a
// token is saved, empty otherwise. The single client-side spelling of
// "attach my token if I have one".
export function storedGitHubTokenHeaders(): HeadersInit {
  const token = readStoredGitHubToken();
  return token === '' ? {} : { Authorization: `Bearer ${token}` };
}

export function readStoredGitHubSession(): StoredGitHubSession | undefined {
  const parsed = readStoredJSON(GITHUB_SESSION_STORAGE_KEY);
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  return {
    expiresAt: readEpoch(record.expiresAt),
    refreshToken:
      typeof record.refreshToken === 'string' && record.refreshToken !== ''
        ? record.refreshToken
        : undefined,
    refreshTokenExpiresAt: readEpoch(record.refreshTokenExpiresAt),
  };
}

function readEpoch(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

// Saves a manually supplied token (a pasted PAT, or clearing with ''). Any
// refresh session belonged to the previous credential and is dropped with it.
export function saveGitHubTokenToStorage(token: string): void {
  writeStoredJSON(GITHUB_REAUTH_STORAGE_KEY, null);
  writeStorage(token.trim(), undefined);
}

// Clears credentials that stopped working (expired, revoked, refresh refused,
// or discarded by the encryption policy) and marks the session as lapsed for
// consumeGitHubSessionLapse.
function lapseGitHubSession(): void {
  // Set before clearing: the change event that write fires synchronously runs
  // the login gate, which reads the marker.
  writeStoredJSON(GITHUB_REAUTH_STORAGE_KEY, true);
  writeStorage('', undefined);
}

// True once after lapseGitHubSession: the viewer was signed in until their
// credentials died, so re-authenticating directly is what they want. Consumed
// on read so a failed or declined OAuth round trip falls back to /login
// instead of bouncing through GitHub again.
export function consumeGitHubSessionLapse(): boolean {
  const lapsed = readStoredJSON(GITHUB_REAUTH_STORAGE_KEY) === true;
  writeStoredJSON(GITHUB_REAUTH_STORAGE_KEY, null);
  return lapsed;
}

// Saves a grant from the OAuth flow or a refresh: the access token always,
// plus a session entry when GitHub issued lifetimes or a refresh token.
export function saveGitHubGrantToStorage(
  grant: OAuthTokenGrant,
  now: number = Date.now()
): void {
  const session: StoredGitHubSession = {
    expiresAt:
      grant.expiresIn == null ? undefined : now + grant.expiresIn * 1000,
    refreshToken: grant.refreshToken,
    refreshTokenExpiresAt:
      grant.refreshTokenExpiresIn == null
        ? undefined
        : now + grant.refreshTokenExpiresIn * 1000,
  };
  const hasSession = Object.values(session).some((value) => value != null);
  writeStoredJSON(GITHUB_REAUTH_STORAGE_KEY, null);
  writeStorage(grant.accessToken.trim(), hasSession ? session : undefined);
}

// Enabling token encryption is a credential-policy boundary, not a gradual
// migration: discard any browser session whose access token is still bare.
// Its refresh token is cleared with it so the old session cannot silently
// upgrade itself without the viewer completing a fresh authorization.
export function discardUnsealedGitHubCredentials(
  tokenEncryptionRequired: boolean
): boolean {
  const token = readStoredGitHubToken();
  if (!tokenEncryptionRequired || token === '' || isSealedToken(token)) {
    return false;
  }
  lapseGitHubSession();
  return true;
}

function writeStorage(
  token: string,
  session: StoredGitHubSession | undefined
): void {
  try {
    if (token === '') {
      globalThis.window?.localStorage.removeItem(GITHUB_TOKEN_STORAGE_KEY);
    } else {
      globalThis.window?.localStorage.setItem(GITHUB_TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // Browsers can disable storage; in-memory state still works for the page.
  }
  writeStoredJSON(GITHUB_SESSION_STORAGE_KEY, token === '' ? null : session);
  syncTokenPresenceCookie(token !== '');
  globalThis.window?.dispatchEvent(new Event(GITHUB_TOKEN_CHANGE_EVENT));
}

// --- External store for React ---------------------------------------------

export interface GitHubTokenSnapshot {
  token: string;
  // Bumps on every change to the token, for consumers that key a refetch on
  // "the credential changed" rather than on the token string itself.
  version: number;
}

const SERVER_TOKEN_SNAPSHOT: GitHubTokenSnapshot = { token: '', version: 0 };
let tokenSnapshot: GitHubTokenSnapshot | undefined;

// Stable-identity snapshot of the token slot: the same object is returned
// until the stored token actually changes, as useSyncExternalStore requires.
export function getGitHubTokenSnapshot(): GitHubTokenSnapshot {
  const token = readStoredGitHubToken();
  if (tokenSnapshot == null) {
    tokenSnapshot = { token, version: 0 };
  } else if (tokenSnapshot.token !== token) {
    tokenSnapshot = { token, version: tokenSnapshot.version + 1 };
  }
  return tokenSnapshot;
}

export function getServerGitHubTokenSnapshot(): GitHubTokenSnapshot {
  return SERVER_TOKEN_SNAPSHOT;
}

// Notifies on same-tab writes (the change event) and other-tab writes (the
// native storage event).
export function subscribeToGitHubToken(listener: () => void): () => void {
  window.addEventListener(GITHUB_TOKEN_CHANGE_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(GITHUB_TOKEN_CHANGE_EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

// --- Refresh ---------------------------------------------------------------

// Refresh this far ahead of expiry so a request started just before the
// deadline never rides an already-dead token.
const REFRESH_LEAD_MS = 5 * 60 * 1000;

export type GitHubSessionRefreshOutcome =
  // No refreshable session (PAT, OAuth App, or non-expiring GitHub App).
  | 'none'
  // The stored token is good for a while yet; nothing was sent.
  | 'fresh'
  // A new token was minted and stored.
  | 'refreshed'
  // The refresh token is dead; the stored credentials were cleared and the
  // viewer must sign in again.
  | 'signed-out'
  // GitHub or the server was unreachable; the stored token is left as-is and
  // the next check tries again.
  | 'failed';

let inflightRefresh: Promise<GitHubSessionRefreshOutcome> | undefined;

// Whether the stored token is already past its expiry (not merely near it).
// False when the session carries no expiry.
export function isStoredGitHubTokenExpired(now: number = Date.now()): boolean {
  const expiresAt = readStoredGitHubSession()?.expiresAt;
  return expiresAt != null && expiresAt <= now;
}

// When the next proactive session check is due (epoch ms), or undefined when
// the session carries no expiry. Lets the refresher sleep until then instead
// of polling. With a refresh token the check runs ahead of expiry to mint the
// next token; without one (a deployment that disables refresh tokens) it runs
// at expiry to clear the dead token and prompt a fresh sign-in.
export function nextGitHubRefreshDueAt(): number | undefined {
  const session = readStoredGitHubSession();
  if (session?.expiresAt == null) {
    return undefined;
  }
  return session.refreshToken == null
    ? session.expiresAt
    : session.expiresAt - REFRESH_LEAD_MS;
}

// Refreshes the stored access token when it is about to expire. Single-flight:
// concurrent callers share one request, since GitHub rotates the refresh
// token and a second exchange with the same one would be rejected.
export function refreshGitHubSessionIfNeeded(
  fetcher: PlainFetch = fetch
): Promise<GitHubSessionRefreshOutcome> {
  return startRefresh(fetcher, false);
}

function startRefresh(
  fetcher: PlainFetch,
  force: boolean
): Promise<GitHubSessionRefreshOutcome> {
  inflightRefresh ??= runRefresh(fetcher, force).finally(() => {
    inflightRefresh = undefined;
  });
  return inflightRefresh;
}

// The access token minted by the most recent rejection-driven refresh. If
// GitHub rejects that one too, refreshing again would only loop, so the next
// rejection signs out instead.
let tokenFromForcedRefresh: string | undefined;

// Recovers from a server 401 to a request that sent `rejectedToken`. The
// stored expiry said the token was fine, but GitHub (or the server's envelope
// check) disagrees, so the local clock cannot be trusted here: with a refresh
// token, mint a new access token regardless of expiry; otherwise, or when the
// refresh is refused, clear the stored credentials so the login gate
// redirects and the UI drops to its signed-out state. A rejection of a token
// that has already been replaced (a refresh or sign-in raced the request) is
// ignored. Network failures leave the token in place for the next attempt.
export async function recoverFromRejectedGitHubToken(
  rejectedToken: string,
  fetcher: PlainFetch = fetch
): Promise<GitHubSessionRefreshOutcome> {
  if (inflightRefresh != null) {
    await inflightRefresh;
  }
  if (rejectedToken !== readStoredGitHubToken()) {
    return 'none';
  }
  const session = readStoredGitHubSession();
  if (
    session?.refreshToken == null ||
    rejectedToken === tokenFromForcedRefresh
  ) {
    lapseGitHubSession();
    return 'signed-out';
  }
  const outcome = await startRefresh(fetcher, true);
  if (outcome === 'refreshed') {
    tokenFromForcedRefresh = readStoredGitHubToken();
  }
  return outcome;
}

async function runRefresh(
  fetcher: PlainFetch,
  force: boolean
): Promise<GitHubSessionRefreshOutcome> {
  const session = readStoredGitHubSession();
  if (readStoredGitHubToken() === '' || session == null) {
    return 'none';
  }
  const now = Date.now();
  if (session.refreshToken == null) {
    // An expiring token with nothing to refresh it (the deployment omits
    // refresh tokens): once it dies the only recovery is a fresh sign-in, so
    // clear it and let the sign-in prompt surface.
    if (session.expiresAt == null || session.expiresAt > now) {
      return 'none';
    }
    lapseGitHubSession();
    return 'signed-out';
  }
  if (
    !force &&
    session.expiresAt != null &&
    session.expiresAt - now > REFRESH_LEAD_MS
  ) {
    return 'fresh';
  }
  if (
    session.refreshTokenExpiresAt != null &&
    session.refreshTokenExpiresAt <= now
  ) {
    lapseGitHubSession();
    return 'signed-out';
  }

  let response: Response;
  try {
    response = await fetcher('/api/auth/github/refresh', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
  } catch {
    return 'failed';
  }

  if (response.status === 401) {
    lapseGitHubSession();
    return 'signed-out';
  }
  if (!response.ok) {
    return 'failed';
  }

  let record: unknown;
  try {
    record = await response.json();
  } catch {
    return 'failed';
  }
  const grant =
    typeof record === 'object' && record !== null
      ? parseGrantRecord(record as Record<string, unknown>)
      : undefined;
  if (grant == null) {
    return 'failed';
  }
  saveGitHubGrantToStorage(grant);
  return 'refreshed';
}
