/**
 * Staff sign-in session (ADR-0002). Real Firebase phone sign-in needs the owner's Firebase project and is not
 * built; the dev session uses the API's test tokens, which the API rejects in production.
 */

export interface Session {
  uid: string;
  token: string;
  institutionId: string | null;
  role?: string;
  canApproveVouchers?: boolean;
  institutionName?: string;
  /** pending, verified or rejected; the public page is on hold until verified (ADR-0023). */
  institutionStatus?: string;
}

export function createDevSession(input: { uid: string; phoneE164: string; isDev: boolean }): Session {
  if (!input.isDev) throw new Error('Dev sign-in is only available in development builds');
  return { uid: input.uid, token: `test:${input.uid}|${input.phoneE164}`, institutionId: null };
}

export type ClaimResult =
  | {
      ok: true;
      institutionId: string;
      role: string;
      canApproveVouchers?: boolean;
      institutionName?: string;
      institutionStatus?: string;
    }
  | { ok: false; reason: string };

async function callApi(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; reason: string }> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    return { ok: false, reason: 'NETWORK' };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // keep empty body
  }
  if (!response.ok) return { ok: false, reason: typeof body.code === 'string' ? body.code : `HTTP_${response.status}` };
  return { ok: true, body };
}

function firstMembership(body: Record<string, unknown>): ClaimResult {
  const list = body.memberships as
    | Array<{
        institutionId?: unknown;
        role?: unknown;
        canApproveVouchers?: unknown;
        institutionName?: unknown;
        institutionStatus?: unknown;
      }>
    | undefined;
  const first = list?.[0];
  if (!first || typeof first.institutionId !== 'string') return { ok: false, reason: 'NO_INVITE' };
  return {
    ok: true,
    institutionId: first.institutionId,
    role: String(first.role ?? ''),
    canApproveVouchers: first.canApproveVouchers === true,
    ...(typeof first.institutionName === 'string' && first.institutionName
      ? { institutionName: first.institutionName }
      : {}),
    ...(typeof first.institutionStatus === 'string' ? { institutionStatus: first.institutionStatus } : {}),
  };
}

/** The caller's own active memberships (for a returning member whose invite is already claimed). */
export async function listMyMemberships(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<ClaimResult> {
  const r = await callApi(
    `${baseUrl}/api/v1/me/memberships`,
    { method: 'GET', headers: { Authorization: `Bearer ${session.token}` } },
    fetchImpl,
  );
  return r.ok ? firstMembership(r.body) : r;
}

/** Binds any pending invite to this sign-in; if none is pending, falls back to existing memberships. */
export async function claimInvites(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<ClaimResult> {
  const r = await callApi(
    `${baseUrl}/api/v1/auth/claim-invites`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.token}` },
      body: '{}',
    },
    fetchImpl,
  );
  if (!r.ok) return r;
  const claimed = firstMembership(r.body);
  if (!claimed.ok) return listMyMemberships(baseUrl, session, fetchImpl);
  if (claimed.institutionName) return claimed;
  // The claim answer carries no mosque name; the receipt needs it, so ask once and keep going without it if that fails.
  const mine = await listMyMemberships(baseUrl, session, fetchImpl);
  return mine.ok && mine.institutionId === claimed.institutionId && mine.institutionName
    ? {
        ...claimed,
        institutionName: mine.institutionName,
        ...(mine.institutionStatus ? { institutionStatus: mine.institutionStatus } : {}),
      }
    : claimed;
}

/**
 * Whether the PIN card and the work tabs may show. With real sign-in they need a masjid: a signed-out or
 * no-masjid person must never record money into a queue that would never sync (rule 6). A signed-in person with
 * no masjid sees only the register card, in demo mode too. Only demo mode with nobody signed in (no phone sign-in
 * configured) keeps the sample account.
 */
export function canShowWork(hasPhoneAuth: boolean, session: Session | null): boolean {
  // Signed in with no masjid (real or dev sign-in): only the register card shows, never the sample account.
  if (session) return Boolean(session.institutionId);
  return !hasPhoneAuth;
}

/**
 * True when the app session no longer matches Firebase: Firebase finished restoring and reports no user (null) or
 * another person. `undefined` means unknown (for example offline, SDK not loaded): the session is kept.
 */
export function sessionIsStale(sessionUid: string, firebaseUid: string | null | undefined): boolean {
  return firebaseUid !== undefined && firebaseUid !== sessionUid;
}

/**
 * Ends the session. Per-person screen state (money lists, forms, PIN, unlocked flag) lives in many React states, so
 * instead of resetting each one the page is reloaded: the next person starts from the PIN gate and sign-in with
 * nothing of the previous person in memory. The encrypted queue is already saved on every change, so nothing is
 * lost. A failing Firebase sign-out still clears the session and reloads.
 */
export async function endSession(deps: {
  signOut: () => Promise<void>;
  removeSession: () => void;
  reload: () => void;
}): Promise<void> {
  try {
    await deps.signOut();
  } catch {
    // Clear and reload anyway; the stored session is gone, so the Firebase user cannot be used by the app.
  }
  deps.removeSession();
  deps.reload();
}
