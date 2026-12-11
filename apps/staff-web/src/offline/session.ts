/**
 * Staff sign-in session (ADR-0002). Real Firebase phone sign-in needs the owner's Firebase project and is not
 * built; the dev session uses the API's test tokens, which the API rejects in production.
 */

export interface Session {
  uid: string;
  token: string;
  institutionId: string | null;
}

export function createDevSession(input: { uid: string; phoneE164: string; isDev: boolean }): Session {
  if (!input.isDev) throw new Error('Dev sign-in is only available in development builds');
  return { uid: input.uid, token: `test:${input.uid}|${input.phoneE164}`, institutionId: null };
}

export type ClaimResult = { ok: true; institutionId: string; role: string } | { ok: false; reason: string };

/** Binds any pending invite to this sign-in and returns the institution to work in. */
export async function claimInvites(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<ClaimResult> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/claim-invites`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.token}` },
      body: '{}',
    });
  } catch {
    return { ok: false, reason: 'NETWORK' };
  }
  let body: { code?: unknown; memberships?: Array<{ institutionId?: unknown; role?: unknown }> } = {};
  try {
    body = await response.json();
  } catch {
    // keep empty body
  }
  if (!response.ok) return { ok: false, reason: typeof body.code === 'string' ? body.code : `HTTP_${response.status}` };
  const first = body.memberships?.[0];
  if (!first || typeof first.institutionId !== 'string') return { ok: false, reason: 'NO_INVITE' };
  return { ok: true, institutionId: first.institutionId, role: String(first.role ?? '') };
}
