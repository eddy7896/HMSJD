#!/usr/bin/env node
// Demo API with made-up data, held in memory (nothing is stored). Started by `npm run demo`.
// All names, phone numbers and amounts are invented. It refuses to run in production.
import { buildApp } from '../../apps/api/src/app.ts';
import { InMemoryMemberStore } from '../../apps/api/src/repositories/memberRepository.ts';

if (process.env.NODE_ENV === 'production') {
  console.error('The demo API never runs in production.');
  process.exit(1);
}

const memberStore = new InMemoryMemberStore();
const app = await buildApp({
  nodeEnv: 'development',
  allowTestTokens: true,
  memberStore,
  corsOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
});

// Seeded history sits in last month (all in the past); waiting items are dated today.
const now = new Date();
const today = now.toISOString().slice(0, 10);
const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
const month = prev.toISOString().slice(0, 7);
const day = (d) => `${month}-${String(d).padStart(2, '0')}`;

const inst = await memberStore.createInstitution('Masjid Noor (Demo)');
const LOGINS = [
  { key: 'treas', phone: '+910000000001', role: 'treasurer', approves: false },
  { key: 'pres', phone: '+910000000002', role: 'president', approves: true },
  { key: 'comm1', phone: '+910000000003', role: 'committee', approves: true },
  { key: 'comm2', phone: '+910000000004', role: 'committee', approves: false },
];
// A made-up person with no masjid: sign in with this number to try "Register your masjid". No membership and no
// invite are created for it. A masjid registered in the demo stays pending: verifying needs the platform owner
// (test tokens cannot be owners, ADR-0023), and the demo has no verify shortcut.
const NEW_PERSON = { phone: '+910000000009', role: 'no masjid yet (can register one)' };
const tok = {};
for (const l of LOGINS) {
  const uid = `dev-${l.phone}`;
  const u = await memberStore.upsertUser(uid, l.phone);
  await memberStore.upsertMembership({ institutionId: inst.id, appUserId: u.id, role: l.role, canApproveVouchers: l.approves });
  tok[l.key] = `test:${uid}|${l.phone}`;
}
// One made-up waiting invitation so the president's Members screen has something to show.
await memberStore.createInvite(
  { institutionId: inst.id, phoneE164: '+910000000007', role: 'committee', canApproveVouchers: false, invitedByUserId: null },
  { maxVicePresidents: 2 },
);
const call = async (who, method, url, payload, extra = {}) => {
  const r = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${tok[who]}`, 'x-institution-id': inst.id, ...extra },
    payload,
  });
  if (r.statusCode >= 400) console.log('seed warning', method, url, r.statusCode, r.body.slice(0, 120));
  return r;
};

for (const [code, paise] of [['general', 50000000], ['zakat', 25000000], ['property_income', 10000000], ['sadaqat', 3000000]]) {
  const p = await call('treas', 'POST', `/api/v1/funds/${code}/opening-balance`, { openingBalancePaise: paise });
  await call('pres', 'POST', `/api/v1/ledger/corrections/${p.json().request.id}/decision`, { decision: 'approved' });
}
const households = [];
for (const [name, lane, house] of [
  ['Abdul Karim', 'Lane 1', 'House 12'],
  ['Imran Sheikh', 'Lane 1', 'Near the tea stall'],
  ['Salma Begum', 'Lane 2', 'House 4'],
  ['Yusuf Ansari', 'Lane 3', 'Blue gate'],
]) {
  const r = await call('treas', 'POST', '/api/v1/households', { headName: name, lane, houseOrLandmark: house });
  households.push(r.json().household?.id);
}
let n = 0;
for (const [i, amt, fund, d] of [[0, 150000, 'general', 3], [1, 50000, 'general', 4], [2, 100000, 'zakat', 5], [3, 25000, 'sadaqat', 6]]) {
  await call('treas', 'POST', '/api/v1/ledger/entries', { fundCode: fund, entryKind: 'chanda', amountPaise: amt, businessDate: day(d), householdId: households[i] }, { 'idempotency-key': `seed-chanda-${n++}` });
}
const stroke = [[[100, 500], [300, 200], [500, 600], [700, 300], [900, 500]]];
await call('treas', 'POST', '/api/v1/cash-counts', {
  fundCode: 'general',
  sourceKind: 'jummah',
  recorderName: 'Abdul Karim',
  witness1Name: 'Imran Sheikh',
  witness2Name: 'Yusuf Ansari',
  denominations: [{ denominationPaise: 50000, count: 10 }, { denominationPaise: 10000, count: 25 }, { denominationPaise: 2000, count: 40 }],
  businessDate: day(11),
  witnessSignatures: { witness1: stroke, witness2: stroke },
}, { 'idempotency-key': 'seed-cash-1' });

// Last month is published while nothing is waiting; then waiting items are added for this month.
await call('pres', 'POST', `/api/v1/reports/${month}/publish`, {});

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 5)]);
const photo = await app.inject({
  method: 'POST',
  url: '/api/v1/bill-photos',
  headers: { authorization: `Bearer ${tok.treas}`, 'x-institution-id': inst.id, 'content-type': 'image/jpeg', 'idempotency-key': 'seed-photo-1' },
  payload: jpeg,
});
const ref = photo.json().billPhoto.ref;
await call('treas', 'POST', '/api/v1/vouchers', { fundCode: 'general', amountPaise: 120000, purpose: 'Electricity bill', billPhotoRef: ref, paid: false, businessDate: today }, { 'idempotency-key': 'seed-v1' });
const v2 = await call('treas', 'POST', '/api/v1/vouchers', { fundCode: 'general', amountPaise: 800000, purpose: 'Roof repair', billPhotoRef: ref, paid: false, businessDate: today }, { 'idempotency-key': 'seed-v2' });
await call('pres', 'POST', `/api/v1/vouchers/${v2.json().voucher.id}/decide`, { decision: 'approved' });
const v3 = await call('treas', 'POST', '/api/v1/vouchers', { fundCode: 'general', amountPaise: 30000, purpose: 'medical', isWelfare: true, beneficiaryName: 'Salma Begum', billPhotoRef: ref, paid: true, businessDate: today }, { 'idempotency-key': 'seed-v3' });
await call('pres', 'POST', `/api/v1/vouchers/${v3.json().voucher.id}/decide`, { decision: 'rejected' });
await call('treas', 'POST', '/api/v1/transfers', { fromFundCode: 'general', toFundCode: 'property_income', amountPaise: 200000, reason: 'Rent shortfall', businessDate: today });
const ledger = (await call('treas', 'GET', '/api/v1/ledger')).json().entries;
const cash = ledger.find((e) => e.entryKind === 'cash_count');
if (cash) await call('treas', 'POST', `/api/v1/ledger/entries/${cash.id}/reverse`, { reason: 'Counted twice', businessDate: today }, { 'idempotency-key': 'seed-rev-1' });
await call('pres', 'PUT', '/api/v1/settings', { voucherThresholdPaise: 500000, hijriAdjustDays: 0 });

await app.listen({ port: Number(process.env.PORT ?? 3001), host: '127.0.0.1' });
// run-all.mjs reads this line to print the links.
console.log(`DEMO_READY ${JSON.stringify({ institutionId: inst.id, month, logins: [...LOGINS, NEW_PERSON].map(({ phone, role }) => ({ phone, role })) })}`);
