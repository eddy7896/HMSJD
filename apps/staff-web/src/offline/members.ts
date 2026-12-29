/**
 * Members and invites (president only, manage_members). Online-only: nothing here is queued, and an offline
 * action says so instead of saving anything. An invite message holds the masjid name and the app link only:
 * no token, no code and no other personal data.
 */
import { type Locale, t } from '@hmsjd/i18n';
import { hasRight } from '@hmsjd/permissions';
import type { Tone } from '../components/tone.ts';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export type InviteRole = 'treasurer' | 'vice_president' | 'committee';
/** The president cannot be invited: a masjid has exactly one (the API refuses it too). */
export const INVITE_ROLES: readonly InviteRole[] = ['treasurer', 'vice_president', 'committee'];
/** Matches the API (memberService MAX_VICE_PRESIDENTS). */
export const MAX_VICE_PRESIDENTS = 2;

export interface MemberView {
  institutionId: string;
  appUserId: string;
  role: string;
  canApproveVouchers: boolean;
  active: boolean;
}
export interface InviteView {
  id: string;
  phoneE164: string;
  role: string;
  canApproveVouchers: boolean;
  status: 'pending' | 'accepted' | 'revoked' | 'cancelled';
}

const ur = (locale: Locale) => (locale === 'ur' ? 1 : 0);

/** Only the president manages members; the vice president and everyone else never see this screen. */
export function canManageMembers(role: string | undefined): boolean {
  return hasRight(role ?? '', 'manage_members');
}

/** A vice president always approves; only a committee member has the switch. */
export function showVoucherToggle(role: string): boolean {
  return role === 'committee';
}

/** The president row (and a pending president invite) has no edit or revoke. */
export function canChangeRole(role: string): boolean {
  return role !== 'president';
}

const ROLE_LABEL: Record<string, [string, string]> = {
  president: ['President', 'صدر'],
  vice_president: ['Vice president', 'نائب صدر'],
  treasurer: ['Treasurer', 'خزانچی'],
  committee: ['Committee member', 'کمیٹی رکن'],
};
export const roleLabel = (role: string, locale: Locale): string => (ROLE_LABEL[role] ?? [role, role])[ur(locale)];

export function inviteStateLabel(status: InviteView['status'], locale: Locale): { tone: Tone; text: string } {
  if (status === 'pending') return { tone: 'wait', text: ['Invited', 'مدعو'][ur(locale)] };
  if (status === 'accepted') return { tone: 'ok', text: ['Joined', 'شامل ہو گیا'][ur(locale)] };
  if (status === 'revoked') return { tone: 'bad', text: ['Revoked', 'واپس لی گئی'][ur(locale)] };
  return { tone: 'bad', text: ['Cancelled', 'منسوخ'][ur(locale)] };
}

/** The vice-president count that counts against the limit: active members plus pending invites. */
/** The vice-president count line, for example "Vice presidents: 0 of 2 allowed". */
export function vicePresidentLine(count: number, locale: Locale): string {
  return locale === 'ur'
    ? `نائب صدر: زیادہ سے زیادہ ${MAX_VICE_PRESIDENTS} میں سے ${count}`
    : `Vice presidents: ${count} of ${MAX_VICE_PRESIDENTS} allowed`;
}

export function vicePresidentCount(members: MemberView[], invites: InviteView[]): number {
  return (
    members.filter((m) => m.active && m.role === 'vice_president').length +
    invites.filter((i) => i.status === 'pending' && i.role === 'vice_president').length
  );
}

const MESSAGES: Record<string, [string, string]> = {
  VICE_PRESIDENT_LIMIT: [
    'A masjid can have at most two vice presidents.',
    'ایک مسجد میں زیادہ سے زیادہ دو نائب صدر ہو سکتے ہیں۔',
  ],
  INVITE_EXISTS: ['This number already has an invitation waiting.', 'اس نمبر کے لیے دعوت پہلے سے موجود ہے۔'],
  ALREADY_MEMBER: ['This person is already a member.', 'یہ شخص پہلے سے رکن ہے۔'],
  INVALID_PHONE: ['Enter a 10-digit mobile number.', 'دس ہندسوں کا موبائل نمبر لکھیں۔'],
  INVALID_ROLE: ['Choose a role from the list.', 'فہرست میں سے کردار چنیں۔'],
  ROLE_NOT_ALLOWED: [
    'A masjid has exactly one president, and the president cannot be changed here.',
    'مسجد کا صدر ایک ہی ہوتا ہے، اور یہاں اسے بدلا نہیں جا سکتا۔',
  ],
  INVITE_NOT_FOUND: [
    'That invitation is no longer waiting. Refresh the list.',
    'یہ دعوت اب باقی نہیں۔ فہرست دوبارہ کھولیں۔',
  ],
  MEMBERSHIP_NOT_FOUND: ['That member is already removed.', 'یہ رکن پہلے ہی ہٹایا جا چکا ہے۔'],
  CANNOT_REVOKE_SELF: ['You cannot remove yourself.', 'آپ خود کو نہیں ہٹا سکتے۔'],
  NETWORK: [
    'No internet. Managing members needs the internet; try again when online.',
    'انٹرنیٹ نہیں ہے۔ اراکین کا انتظام انٹرنیٹ پر ہوتا ہے؛ جڑنے پر دوبارہ کوشش کریں۔',
  ],
  FORBIDDEN: ['Only the president can do this.', 'یہ کام صرف صدر کر سکتا ہے۔'],
};
export function memberMessage(code: string, locale: Locale): string {
  const m = MESSAGES[code];
  if (m) return m[ur(locale)];
  return locale === 'ur' ? `یہ کام مکمل نہیں ہو سکا (${code})۔` : `Could not complete this step (${code}).`;
}

/** The text of an invite: masjid name, role and app link only. Never a token, a code or a phone number. */
export function buildInviteMessage(input: { mosqueName: string; role: string; link: string; locale: Locale }): string {
  const role = roleLabel(input.role, input.locale);
  if (input.locale === 'ur') {
    return `السلام علیکم۔ ${input.mosqueName} نے آپ کو ${t('ur', 'app.title')} ایپ میں ${role} کے طور پر مدعو کیا ہے۔ ایپ یہاں کھولیں اور اپنے اسی فون نمبر سے سائن اِن کریں: ${input.link}`;
  }
  return `Assalamu alaikum. ${input.mosqueName} has invited you to ${t('en', 'app.title')} as ${role}. Open the app here and sign in with this phone number: ${input.link}`;
}

export function whatsappLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}
export function smsLink(phoneE164: string, text: string): string {
  return `sms:${phoneE164}?body=${encodeURIComponent(text)}`;
}

type Fetch = typeof fetch;

export async function listMembers(
  baseUrl: string,
  session: Session,
  fetchImpl: Fetch = fetch,
): Promise<VoucherCallResult<{ members: MemberView[]; invites: InviteView[] }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/members', { method: 'GET' }, fetchImpl);
  return r.ok
    ? {
        ok: true,
        members: (r.body.memberships as MemberView[]) ?? [],
        invites: (r.body.invites as InviteView[]) ?? [],
      }
    : r;
}

export async function inviteMember(
  baseUrl: string,
  session: Session,
  input: { phoneE164: string; role: InviteRole; canApproveVouchers: boolean },
  fetchImpl: Fetch = fetch,
): Promise<VoucherCallResult<{ invite: InviteView }>> {
  if (!(INVITE_ROLES as readonly string[]).includes(input.role)) return { ok: false, reason: 'INVALID_ROLE' };
  const r = await authedCall(
    baseUrl,
    session,
    '/api/v1/members/invites',
    {
      method: 'POST',
      body: JSON.stringify({
        phoneE164: input.phoneE164,
        role: input.role,
        canApproveVouchers: showVoucherToggle(input.role) && input.canApproveVouchers,
      }),
    },
    fetchImpl,
  );
  return r.ok ? { ok: true, invite: r.body.invite as InviteView } : r;
}

export async function updateInvite(
  baseUrl: string,
  session: Session,
  id: string,
  patch: { role?: InviteRole; canApproveVouchers?: boolean },
  fetchImpl: Fetch = fetch,
): Promise<VoucherCallResult<{ invite: InviteView }>> {
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/members/invites/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
    fetchImpl,
  );
  return r.ok ? { ok: true, invite: r.body.invite as InviteView } : r;
}

export async function cancelInvite(
  baseUrl: string,
  session: Session,
  id: string,
  fetchImpl: Fetch = fetch,
): Promise<VoucherCallResult<unknown>> {
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/members/invites/${encodeURIComponent(id)}`,
    // Fastify 5 rejects an empty body under a JSON content-type, so send '{}'.
    { method: 'DELETE', body: '{}' },
    fetchImpl,
  );
  return r.ok ? { ok: true } : r;
}

export async function revokeMember(
  baseUrl: string,
  session: Session,
  appUserId: string,
  fetchImpl: Fetch = fetch,
): Promise<VoucherCallResult<unknown>> {
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/members/${encodeURIComponent(appUserId)}/revoke`,
    // Fastify 5 rejects an empty body under a JSON content-type, so send '{}'.
    { method: 'POST', body: '{}' },
    fetchImpl,
  );
  return r.ok ? { ok: true } : r;
}
