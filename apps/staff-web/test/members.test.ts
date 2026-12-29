import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildInviteMessage,
  cancelInvite,
  canChangeRole,
  canManageMembers,
  INVITE_ROLES,
  inviteStateLabel,
  inviteMember,
  listMembers,
  memberMessage,
  revokeMember,
  showVoucherToggle,
  smsLink,
  updateInvite,
  vicePresidentCount,
  vicePresidentLine,
  whatsappLink,
} from '../src/offline/members.ts';
import { resolveAppUrl } from '../src/config.ts';
import type { Session } from '../src/offline/session.ts';

const IID = '11111111-1111-4111-8111-111111111111';
const session: Session = { uid: 'u1', token: 'tok', institutionId: IID, role: 'president' };

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const hdr = (c: { init: RequestInit }) => c.init.headers as Record<string, string>;

test('wa.me link has digits only and encodes spaces, ampersand and Urdu', () => {
  const text = 'Masjid Noor & Sons: السلام علیکم';
  const link = whatsappLink('+910000000005', text);
  assert.ok(link.startsWith('https://wa.me/910000000005?text='));
  const encoded = link.split('?text=')[1];
  assert.doesNotMatch(encoded, /[ &]/);
  assert.equal(decodeURIComponent(encoded), text);
});

test('sms link keeps the plus in the number and encodes the body', () => {
  const link = smsLink('+910000000005', 'a b&c');
  assert.equal(link, 'sms:+910000000005?body=a%20b%26c');
});

test('invite message holds masjid name and link, in both languages, and nothing secret', () => {
  for (const locale of ['en', 'ur'] as const) {
    const m = buildInviteMessage({ mosqueName: 'Masjid Noor', role: 'treasurer', link: 'https://app.test', locale });
    assert.ok(m.includes('Masjid Noor'));
    assert.ok(m.includes('https://app.test'));
    assert.doesNotMatch(m, /token|otp|\+91|\d{6}/i);
  }
  assert.match(buildInviteMessage({ mosqueName: 'M', role: 'committee', link: 'x', locale: 'ur' }), /[؀-ۿ]/);
});

test('API helpers use the right method, path and headers', async () => {
  const f = fakeFetch(200, { memberships: [], invites: [] });
  await listMembers('https://api.test', session, f.impl);
  assert.equal(f.calls[0].url, 'https://api.test/api/v1/members');
  assert.equal(f.calls[0].init.method, 'GET');
  assert.equal(hdr(f.calls[0]).Authorization, 'Bearer tok');
  assert.equal(hdr(f.calls[0])['x-institution-id'], IID);

  const g = fakeFetch(201, { invite: { id: 'i1' } });
  await inviteMember(
    'https://api.test',
    session,
    { phoneE164: '+910000000005', role: 'committee', canApproveVouchers: true },
    g.impl,
  );
  assert.equal(g.calls[0].url, 'https://api.test/api/v1/members/invites');
  assert.equal(g.calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(String(g.calls[0].init.body)), {
    phoneE164: '+910000000005',
    role: 'committee',
    canApproveVouchers: true,
  });

  const h = fakeFetch(200, { invite: { id: 'i1' } });
  await updateInvite('https://api.test', session, 'i1', { canApproveVouchers: false }, h.impl);
  assert.equal(h.calls[0].url, 'https://api.test/api/v1/members/invites/i1');
  assert.equal(h.calls[0].init.method, 'PATCH');

  const d = fakeFetch(200, { cancelled: true });
  const r = await cancelInvite('https://api.test', session, 'i1', d.impl);
  assert.equal(r.ok, true);
  assert.equal(d.calls[0].init.method, 'DELETE');
  assert.equal(d.calls[0].init.body, '{}');
  assert.equal(d.calls[0].url, 'https://api.test/api/v1/members/invites/i1');

  const v = fakeFetch(200, { revoked: true });
  await revokeMember('https://api.test', session, 'u9', v.impl);
  assert.equal(v.calls[0].url, 'https://api.test/api/v1/members/u9/revoke');
  assert.equal(v.calls[0].init.method, 'POST');
  assert.equal(v.calls[0].init.body, '{}');
});

test('a vice president invite never sends the voucher flag as true', async () => {
  const f = fakeFetch(201, { invite: {} });
  await inviteMember(
    'https://api.test',
    session,
    { phoneE164: '+910000000005', role: 'vice_president', canApproveVouchers: true },
    f.impl,
  );
  assert.equal(JSON.parse(String(f.calls[0].init.body)).canApproveVouchers, false);
});

test('role options exclude president; president is refused client-side', async () => {
  assert.deepEqual([...INVITE_ROLES], ['treasurer', 'vice_president', 'committee']);
  const f = fakeFetch(201, {});
  const r = await inviteMember(
    'https://api.test',
    session,
    { phoneE164: '+910000000005', role: 'president' as never, canApproveVouchers: false },
    f.impl,
  );
  assert.deepEqual(r, { ok: false, reason: 'INVALID_ROLE' });
  assert.equal(f.calls.length, 0);
});

test('voucher toggle: hidden for vice president, shown for committee', () => {
  assert.equal(showVoucherToggle('vice_president'), false);
  assert.equal(showVoucherToggle('committee'), true);
  assert.equal(showVoucherToggle('treasurer'), false);
});

test('only the president sees Members; the president row has no edit or revoke', () => {
  assert.equal(canManageMembers('president'), true);
  for (const r of ['vice_president', 'treasurer', 'committee', undefined]) assert.equal(canManageMembers(r), false);
  assert.equal(canChangeRole('president'), false);
  assert.equal(canChangeRole('committee'), true);
});

test('API errors surface in plain words in both languages, including the vice president limit', async () => {
  const f = fakeFetch(409, { code: 'VICE_PRESIDENT_LIMIT' });
  const r = await inviteMember(
    'https://api.test',
    session,
    { phoneE164: '+910000000005', role: 'vice_president', canApproveVouchers: false },
    f.impl,
  );
  assert.deepEqual(r, { ok: false, reason: 'VICE_PRESIDENT_LIMIT' });
  assert.match(memberMessage('VICE_PRESIDENT_LIMIT', 'en'), /two vice presidents/);
  assert.match(memberMessage('VICE_PRESIDENT_LIMIT', 'ur'), /[؀-ۿ]/);
  assert.doesNotMatch(memberMessage('VICE_PRESIDENT_LIMIT', 'en'), /VICE_PRESIDENT_LIMIT/);
  const offline = (async () => {
    throw new Error('x');
  }) as unknown as typeof fetch;
  assert.deepEqual(await listMembers('https://api.test', session, offline), { ok: false, reason: 'NETWORK' });
});

test('vice president count covers active members and pending invites only', () => {
  const m = (role: string, active: boolean) => ({
    institutionId: IID,
    appUserId: 'a',
    role,
    canApproveVouchers: false,
    active,
  });
  const i = (role: string, status: 'pending' | 'cancelled') => ({
    id: 'i',
    phoneE164: '+910000000005',
    role,
    canApproveVouchers: false,
    status,
  });
  assert.equal(
    vicePresidentCount(
      [m('vice_president', true), m('vice_president', false)],
      [i('vice_president', 'pending'), i('vice_president', 'cancelled')],
    ),
    2,
  );
});

test('the Urdu invite message uses the product name ہماری مسجد', () => {
  const m = buildInviteMessage({ mosqueName: 'M', role: 'treasurer', link: 'x', locale: 'ur' });
  assert.ok(m.includes('ہماری مسجد'));
  assert.ok(!m.includes('حماری'));
});

test('an empty or blank VITE_APP_URL falls back to the page origin', () => {
  assert.equal(resolveAppUrl('', 'https://here.test'), 'https://here.test');
  assert.equal(resolveAppUrl('   ', 'https://here.test'), 'https://here.test');
  assert.equal(resolveAppUrl(undefined, 'https://here.test'), 'https://here.test');
  assert.equal(resolveAppUrl(' https://app.test ', 'https://here.test'), 'https://app.test');
});

test('revoked invites are labelled Revoked, cancelled ones Cancelled, in both languages', () => {
  assert.equal(inviteStateLabel('revoked', 'en').text, 'Revoked');
  assert.equal(inviteStateLabel('cancelled', 'en').text, 'Cancelled');
  assert.notEqual(inviteStateLabel('revoked', 'ur').text, inviteStateLabel('cancelled', 'ur').text);
  assert.match(inviteStateLabel('revoked', 'ur').text, /[؀-ۿ]/);
});

test('canManageMembers follows the manage_members right', () => {
  const src = readFileSync(new URL('../src/offline/members.ts', import.meta.url), 'utf8');
  assert.match(src, /hasRight\(role \?\? '', 'manage_members'\)/);
});

test('the vice-president line says how many are allowed', () => {
  assert.equal(vicePresidentLine(0, 'en'), 'Vice presidents: 0 of 2 allowed');
  assert.equal(vicePresidentLine(2, 'en'), 'Vice presidents: 2 of 2 allowed');
  assert.match(vicePresidentLine(1, 'ur'), /2/);
});
