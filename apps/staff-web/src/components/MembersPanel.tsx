import type { Locale } from '@hmsjd/i18n';
import { useEffect, useState } from 'react';
import { normalizeIndianPhone } from '../offline/firebaseAuth.ts';
import {
  buildInviteMessage,
  cancelInvite,
  canChangeRole,
  INVITE_ROLES,
  type InviteRole,
  type InviteView,
  inviteMember,
  inviteStateLabel,
  listMembers,
  type MemberView,
  memberMessage,
  revokeMember,
  roleLabel,
  showVoucherToggle,
  smsLink,
  updateInvite,
  vicePresidentCount,
  vicePresidentLine,
  whatsappLink,
} from '../offline/members.ts';
import type { Session } from '../offline/session.ts';
import { StatusChip } from './AppChrome.tsx';

const TEXT = {
  title: ['Members', 'اراکین'],
  invitePerson: ['Invite someone', 'کسی کو مدعو کریں'],
  close: ['Close', 'بند کریں'],
  phone: ['Mobile number', 'موبائل نمبر'],
  role: ['Role', 'کردار'],
  approves: ['Can approve vouchers', 'واؤچر منظور کر سکتا ہے'],
  vpApproves: ['A vice president always approves vouchers.', 'نائب صدر ہمیشہ واؤچر منظور کرتا ہے۔'],
  add: ['Add and invite', 'شامل کریں اور دعوت دیں'],
  working: ['Please wait…', 'براہ کرم انتظار کریں…'],
  invited: ['Invited. Send the message now:', 'دعوت بن گئی۔ اب پیغام بھیجیں:'],
  whatsapp: ['Send on WhatsApp', 'واٹس ایپ پر بھیجیں'],
  sms: ['Send by SMS', 'ایس ایم ایس سے بھیجیں'],
  done: ['Done', 'ہو گیا'],
  active: ['Current members', 'موجودہ اراکین'],
  invites: ['Invitations', 'دعوتیں'],
  none: ['Nobody yet.', 'ابھی کوئی نہیں۔'],
  member: ['Member', 'رکن'],
  removed: ['Removed', 'ہٹا دیا گیا'],
  active_chip: ['Active', 'فعال'],
  revoke: ['Remove member', 'رکن کو ہٹائیں'],
  cancel: ['Cancel invitation', 'دعوت منسوخ کریں'],
  confirmRevoke: [
    'Remove this member? They lose access at once.',
    'اس رکن کو ہٹائیں؟ ان کی رسائی فوراً ختم ہو جائے گی۔',
  ],
  confirmCancel: ['Cancel this invitation?', 'یہ دعوت منسوخ کریں؟'],
  hint: [
    'Needs the internet. The message holds only the masjid name, the role and the app link.',
    'انٹرنیٹ چاہیے۔ پیغام میں صرف مسجد کا نام، کردار اور ایپ کا لنک ہوتا ہے۔',
  ],
} as const;

/**
 * President-only member management (manage_members). Every action is online-only and is never queued; offline it
 * says so. The invite text carries the masjid name and the app link only.
 */
export function MembersPanel({
  locale,
  baseUrl,
  session,
  appUrl,
  online = () => navigator.onLine,
}: {
  locale: Locale;
  baseUrl: string;
  session: Session;
  appUrl: string;
  online?: () => boolean;
}) {
  const w = (k: keyof typeof TEXT) => TEXT[k][locale === 'ur' ? 1 : 0];
  const [members, setMembers] = useState<MemberView[]>([]);
  const [invites, setInvites] = useState<InviteView[]>([]);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<InviteRole>('committee');
  const [approves, setApproves] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Errors from the list actions (remove, cancel, toggle) show next to the list, not inside the invite form.
  const [listError, setListError] = useState('');
  // The invite form stays folded away: the people already in the masjid come first.
  const [formOpen, setFormOpen] = useState(false);
  const [sent, setSent] = useState<{ phone: string; role: string } | null>(null);

  async function refresh() {
    if (!online()) return setListError(memberMessage('NETWORK', locale));
    const r = await listMembers(baseUrl, session);
    if (!r.ok) return setListError(memberMessage(r.reason, locale));
    setMembers(r.members);
    setInvites(r.invites);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once per mount
  useEffect(() => {
    void refresh();
  }, []);

  /** Runs one online-only action; offline shows the message and nothing is saved. */
  async function act(
    run: () => Promise<{ ok: boolean; reason?: string }>,
    report: (message: string) => void = setListError,
  ): Promise<boolean> {
    if (!online()) {
      report(memberMessage('NETWORK', locale));
      return false;
    }
    setBusy(true);
    setError('');
    setListError('');
    const r = await run();
    setBusy(false);
    if (!r.ok) {
      report(memberMessage(r.reason ?? 'UNKNOWN', locale));
      return false;
    }
    await refresh();
    return true;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const e164 = normalizeIndianPhone(phone);
    if (!e164) return setError(memberMessage('INVALID_PHONE', locale));
    const ok = await act(
      () => inviteMember(baseUrl, session, { phoneE164: e164, role, canApproveVouchers: approves }),
      setError,
    );
    if (ok) {
      setSent({ phone: e164, role });
      setPhone('');
      setFormOpen(false);
    }
  }

  const vp = vicePresidentCount(members, invites);
  const text = sent
    ? buildInviteMessage({ mosqueName: session.institutionName ?? '', role: sent.role, link: appUrl, locale })
    : '';
  const sortedInvites = [...invites].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));

  return (
    <section className="card">
      <h2>{w('title')}</h2>
      <p>{vicePresidentLine(vp, locale)}</p>

      {sent && session.institutionName && (
        <div className="field-group">
          <p role="status">{w('invited')}</p>
          <p className="hint">{text}</p>
          <a
            className="btn btn-primary"
            href={whatsappLink(sent.phone, text)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {w('whatsapp')}
          </a>
          <a className="btn" href={smsLink(sent.phone, text)} rel="noopener noreferrer">
            {w('sms')}
          </a>
          <button type="button" className="btn btn-quiet" onClick={() => setSent(null)}>
            {w('done')}
          </button>
        </div>
      )}

      {listError && <p role="alert">{listError}</p>}
      <h3>{w('active')}</h3>
      {members.length === 0 ? (
        <p className="hint">{w('none')}</p>
      ) : (
        <ul className="queue-list">
          {members.map((m, i) => (
            <li key={m.appUserId} className="queue-item">
              <span>
                {roleLabel(m.role, locale)} · {w('member')} {i + 1}
                {showVoucherToggle(m.role) && m.canApproveVouchers ? ` · ${w('approves')}` : ''}
              </span>
              <StatusChip tone={m.active ? 'ok' : 'bad'}>{m.active ? w('active_chip') : w('removed')}</StatusChip>
              {m.active && canChangeRole(m.role) && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(w('confirmRevoke'))) void act(() => revokeMember(baseUrl, session, m.appUserId));
                  }}
                >
                  {w('revoke')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3>{w('invites')}</h3>
      {sortedInvites.length === 0 ? (
        <p className="hint">{w('none')}</p>
      ) : (
        <ul className="queue-list">
          {sortedInvites.map((inv) => {
            const state = inviteStateLabel(inv.status, locale);
            const editable = inv.status === 'pending' && canChangeRole(inv.role);
            return (
              <li key={inv.id} className="queue-item">
                <span>
                  <bdi dir="ltr">{inv.phoneE164}</bdi> · {roleLabel(inv.role, locale)}
                </span>
                <StatusChip tone={state.tone}>{state.text}</StatusChip>
                {editable && showVoucherToggle(inv.role) && (
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={inv.canApproveVouchers}
                      disabled={busy}
                      onChange={(e) =>
                        void act(() => updateInvite(baseUrl, session, inv.id, { canApproveVouchers: e.target.checked }))
                      }
                    />
                    {w('approves')}
                  </label>
                )}
                {editable && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(w('confirmCancel'))) void act(() => cancelInvite(baseUrl, session, inv.id));
                    }}
                  >
                    {w('cancel')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {formOpen ? (
        <form onSubmit={submit} className="field-group">
          <p className="hint">{w('hint')}</p>
          <label htmlFor="member-phone">{w('phone')}</label>
          <input
            id="member-phone"
            className="field-input"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <label htmlFor="member-role">{w('role')}</label>
          <select
            id="member-role"
            className="field-input"
            value={role}
            onChange={(e) => setRole(e.target.value as InviteRole)}
          >
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, locale)}
              </option>
            ))}
          </select>
          {showVoucherToggle(role) ? (
            <label className="check-row">
              <input type="checkbox" checked={approves} onChange={(e) => setApproves(e.target.checked)} />
              {w('approves')}
            </label>
          ) : (
            role === 'vice_president' && <p className="hint">{w('vpApproves')}</p>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary btn-large" disabled={busy || !phone.trim()}>
            {busy ? w('working') : w('add')}
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setFormOpen(false)}>
            {w('close')}
          </button>
        </form>
      ) : (
        <button type="button" className="btn btn-primary btn-large" onClick={() => setFormOpen(true)}>
          {w('invitePerson')}
        </button>
      )}
    </section>
  );
}
