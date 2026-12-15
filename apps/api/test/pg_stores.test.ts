import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import pg from 'pg';
import { buildApp } from '../src/app.ts';
import { runMigrations } from '../src/db/migrate.ts';
import { createApiPool } from '../src/db/pool.ts';
import { withTenantTransaction } from '../src/db/tenantTx.ts';
import { toPaise } from '../src/domain/money.ts';
import { createPgStores } from '../src/repositories/pg/index.ts';
import { PgLedgerStore } from '../src/repositories/pg/pgLedgerStore.ts';
import { PgPhase2Store } from '../src/repositories/pg/pgPhase2Store.ts';
import { claimInvitesOnSignIn, inviteMember } from '../src/services/memberService.ts';

// Needs a PostgreSQL server where the connection may create databases and roles (the local
// docker-compose one). Skipped when TEST_DATABASE_URL is not set, so `npm test` works without it.
const ADMIN_URL = process.env.TEST_DATABASE_URL;
const skip = ADMIN_URL ? false : 'TEST_DATABASE_URL is not set';

const dbName = `hmsjd_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
let pool: pg.Pool;
let stores: ReturnType<typeof createPgStores>;
let testUrl: string;

before(async () => {
  if (!ADMIN_URL) return;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const u = new URL(ADMIN_URL);
  u.pathname = `/${dbName}`;
  testUrl = u.toString();
  await runMigrations(testUrl);
  pool = createApiPool(testUrl);
  stores = createPgStores(pool);
});

after(async () => {
  if (!ADMIN_URL) return;
  await pool.end();
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function mosque(name: string, presidentUid: string, phone: string) {
  const inst = await stores.memberStore.createInstitution(name);
  const user = await stores.memberStore.upsertUser(presidentUid, phone);
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: user.id,
    role: 'president',
    canApproveVouchers: true,
  });
  return { inst, user };
}

test('P5-1: migrations apply once and a second run changes nothing', { skip }, async () => {
  assert.deepEqual(await runMigrations(testUrl), []);
});

test('P5-1 / E-TEN: the API connects as the restricted role, so row-level security applies', { skip }, async () => {
  const { rows } = await pool.query('SELECT current_user AS u');
  assert.equal(rows[0].u, 'hmsjd_api');
  // No mosque is set, so tenant tables show nothing and reject writes.
  const a = await mosque('Isolation A', `uidA-${randomUUID()}`, '+15550000001');
  await stores.householdStore.create({
    institutionId: a.inst.id,
    headName: 'Test Head',
    lane: 'L1',
    houseOrLandmark: '1',
    phoneE164: null,
    pledgePaise: null,
    welfareFlag: false,
  });
  const bare = await pool.query('SELECT count(*)::int AS n FROM household');
  assert.equal(bare.rows[0].n, 0);
  await assert.rejects(
    pool.query(`INSERT INTO household (institution_id, head_name, lane, house_or_landmark)
    VALUES ('${a.inst.id}', 'x', 'l', 'h')`),
  );
});

test("P5-1 / E-TEN: one mosque cannot read or change another mosque's data", { skip }, async () => {
  const a = await mosque('Mosque A', `uidA-${randomUUID()}`, '+15550000011');
  const b = await mosque('Mosque B', `uidB-${randomUUID()}`, '+15550000012');
  const h = await stores.householdStore.create({
    institutionId: a.inst.id,
    headName: 'Head A',
    lane: 'L1',
    houseOrLandmark: '2',
    phoneE164: '+15550000099',
    pledgePaise: toPaise(120000),
    welfareFlag: true,
  });
  assert.equal(h.pledgePaise, 120000);
  assert.equal(await stores.householdStore.findById(b.inst.id, h.id), null);
  assert.deepEqual(await stores.householdStore.listByInstitution(b.inst.id), []);
  assert.equal(await stores.householdStore.update(b.inst.id, h.id, 1, { headName: 'Hacked' }), 'not_found');
  const ok = await stores.householdStore.update(a.inst.id, h.id, 1, { headName: 'Head A2', active: false });
  assert.ok(typeof ok === 'object' && ok.version === 2 && ok.headName === 'Head A2' && ok.active === false);
  assert.equal(await stores.householdStore.update(a.inst.id, h.id, 1, { headName: 'stale' }), 'conflict');

  // Inside mosque B's scope, a row that names mosque A is refused by the database itself.
  await assert.rejects(
    withTenantTransaction(pool, b.inst.id, (c) =>
      c.query('INSERT INTO household (institution_id, head_name, lane, house_or_landmark) VALUES ($1, $2, $3, $4)', [
        a.inst.id,
        'x',
        'l',
        'h',
      ]),
    ),
  );
});

test('P5-1: invites are claimed by phone, "my mosques" lists only mine, revoke works', { skip }, async () => {
  const s = stores.memberStore;
  const inst = await s.createInstitution('Claim Mosque');
  const inst2 = await s.createInstitution('Other Mosque');
  const admin = await s.upsertUser(`admin-${randomUUID()}`, null);
  const phone = `+1555${Math.floor(1000000 + Math.random() * 8999999)}`;
  const invite = await s.createInvite({
    institutionId: inst.id,
    phoneE164: phone,
    role: 'treasurer',
    canApproveVouchers: false,
    invitedByUserId: admin.id,
  });
  await s.createInvite({
    institutionId: inst2.id,
    phoneE164: '+15550000000',
    role: 'treasurer',
    canApproveVouchers: false,
    invitedByUserId: admin.id,
  });
  assert.equal((await s.findPendingInvite(inst.id, phone))?.id, invite.id);
  const mine = await s.findPendingInvitesByPhone(phone);
  assert.deepEqual(
    mine.map((i) => i.id),
    [invite.id],
  );

  const uid = `u-${randomUUID()}`;
  const user = await s.upsertUser(uid, phone);
  await s.markInviteAccepted(invite.id, user.id);
  const m = await s.upsertMembership({
    institutionId: inst.id,
    appUserId: user.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  assert.equal(m.active, true);
  assert.deepEqual(await s.findPendingInvitesByPhone(phone), []);

  const list = await s.listActiveMembershipsForUser(uid);
  assert.deepEqual(
    list.map((x) => x.institutionName),
    ['Claim Mosque'],
  );
  assert.equal((await s.findMembership(uid, inst.id))?.role, 'treasurer');
  assert.equal(await s.findMembership(uid, inst2.id), null);

  assert.equal(await s.revokeMembership(inst.id, user.id), true);
  assert.equal(await s.revokeMembership(inst.id, user.id), false);
  assert.deepEqual(await s.listActiveMembershipsForUser(uid), []);
});

test('invites: edit and cancel only while pending and only inside the mosque; counts and member lookup', {
  skip,
}, async () => {
  const s = stores.memberStore;
  const a = await s.createInstitution('Edit Mosque A');
  const b = await s.createInstitution('Edit Mosque B');
  const admin = await s.upsertUser(`admin-${randomUUID()}`, null);
  const phone = `+1556${Math.floor(1000000 + Math.random() * 8999999)}`;
  const mk = (institutionId: string, p: string, role: 'treasurer' | 'vice_president') =>
    s.createInvite({ institutionId, phoneE164: p, role, canApproveVouchers: false, invitedByUserId: admin.id });
  const invite = await mk(a.id, phone, 'treasurer');

  assert.equal(await s.updateInvite(invite.id, b.id, { role: 'committee' }), null);
  assert.equal(await s.cancelInvite(invite.id, b.id), false);
  const edited = await s.updateInvite(invite.id, a.id, { role: 'vice_president', canApproveVouchers: false });
  assert.equal(edited?.role, 'vice_president');
  assert.equal(await s.countVicePresidents(a.id), 1);
  assert.equal(await s.countVicePresidents(a.id, invite.id), 0);

  assert.equal(await s.hasActiveMemberWithPhone(a.id, phone), false);
  assert.equal(await s.cancelInvite(invite.id, a.id), true);
  assert.equal(await s.cancelInvite(invite.id, a.id), false);
  assert.equal(await s.updateInvite(invite.id, a.id, { role: 'treasurer' }), null);
  assert.equal(await s.countVicePresidents(a.id), 0);
  assert.deepEqual(await s.findPendingInvitesByPhone(phone), []);
  assert.equal((await s.listInvites(a.id))[0].status, 'cancelled');

  const user = await s.upsertUser(`u-${randomUUID()}`, phone);
  await s.upsertMembership({
    institutionId: a.id,
    appUserId: user.id,
    role: 'vice_president',
    canApproveVouchers: false,
  });
  assert.equal(await s.hasActiveMemberWithPhone(a.id, phone), true);
  assert.equal(await s.hasActiveMemberWithPhone(b.id, phone), false);
  assert.equal(await s.countVicePresidents(a.id), 1);
});

const rnd = () => `+1557${Math.floor(1000000 + Math.random() * 8999999)}`;

test('invites: two simultaneous vice president invites with one slot left, exactly one wins', { skip }, async () => {
  const s = stores.memberStore;
  const { inst, user } = await mosque('VP Race', `pres-${randomUUID()}`, rnd());
  const base = { institutionId: inst.id, actorUserId: user.id, role: 'vice_president' as const };
  await inviteMember(s, { ...base, phoneE164: rnd() });
  const results = await Promise.allSettled([
    inviteMember(s, { ...base, phoneE164: rnd() }),
    inviteMember(s, { ...base, phoneE164: rnd() }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.equal(failed.reason.code, 'VICE_PRESIDENT_LIMIT');
  assert.equal(failed.reason.statusCode, 409);
  assert.equal(await s.countVicePresidents(inst.id), 2);
});

test('invites: two simultaneous invites for one phone give 409 INVITE_EXISTS, not a 500', { skip }, async () => {
  const s = stores.memberStore;
  const { inst, user } = await mosque('Dup Race', `pres-${randomUUID()}`, rnd());
  const phone = rnd();
  const input = { institutionId: inst.id, actorUserId: user.id, role: 'treasurer' as const, phoneE164: phone };
  const results = await Promise.allSettled([inviteMember(s, input), inviteMember(s, input)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.equal(failed.reason.code, 'INVITE_EXISTS');
  assert.equal(failed.reason.statusCode, 409);
});

test('claim: a cancelled or edited invite is honoured, and two simultaneous claims make one membership', {
  skip,
}, async () => {
  const s = stores.memberStore;
  const { inst, user } = await mosque('Claim Race', `pres-${randomUUID()}`, rnd());
  const base = { institutionId: inst.id, actorUserId: user.id };

  const gone = rnd();
  const cancelled = await inviteMember(s, { ...base, phoneE164: gone, role: 'treasurer' });
  await s.cancelInvite(cancelled.id, inst.id);
  assert.deepEqual(await claimInvitesOnSignIn(s, { firebaseUid: `u-${randomUUID()}`, phoneE164: gone }), []);
  const late = await s.upsertUser(`u-${randomUUID()}`, gone);
  assert.equal(await s.claimInvite(cancelled.id, inst.id, late.id), null);
  assert.equal(await s.hasActiveMemberWithPhone(inst.id, gone), false);

  const phone = rnd();
  const invite = await inviteMember(s, { ...base, phoneE164: phone, role: 'treasurer' });
  await s.updateInvite(invite.id, inst.id, { role: 'committee', canApproveVouchers: true });
  const results = await Promise.all([
    claimInvitesOnSignIn(s, { firebaseUid: `u-${randomUUID()}`, phoneE164: phone }),
    claimInvitesOnSignIn(s, { firebaseUid: `u-${randomUUID()}`, phoneE164: phone }),
  ]);
  const joined = results.flat();
  assert.equal(joined.length, 1);
  assert.equal(joined[0].role, 'committee');
  assert.equal(joined[0].canApproveVouchers, true);
  assert.equal((await s.listMemberships(inst.id)).filter((m) => m.role === 'committee').length, 1);
});

test('P5-1 / E-FIN, E-SYNC: ledger is append-only, receipts count per month, a repeated event records once', {
  skip,
}, async () => {
  const { inst, user } = await mosque('Ledger Mosque', `ul-${randomUUID()}`, '+15550000021');
  const l = stores.ledgerStore;
  const funds = await l.ensureFunds(inst.id);
  assert.equal(funds.length, 7);
  const general = await l.findFundByCode(inst.id, 'general');
  assert.ok(general && !general.restricted);
  const zakat = await l.findFundByCode(inst.id, 'zakat');
  assert.equal(zakat?.restricted, true);

  await l.setOpeningBalance(inst.id, general.id, toPaise(100000), new Date().toISOString());
  const eventId = randomUUID();
  const receipt = await l.nextReceiptNumber(inst.id, '2026-12-11');
  assert.equal(receipt, 'HMSJD-202612-0001');
  assert.equal(await l.nextReceiptNumber(inst.id, '2026-12-12'), 'HMSJD-202612-0002');
  assert.equal(await l.nextReceiptNumber(inst.id, '2027-01-02'), 'HMSJD-202701-0001');

  const entry = {
    institutionId: inst.id,
    fundId: general.id,
    entryKind: 'chanda' as const,
    amountPaise: toPaise(50000),
    householdId: null,
    beneficiaryName: null,
    reason: null,
    reversesEntryId: null,
    clientEventId: eventId,
    businessDate: '2026-12-11',
    recordedAtClient: '2026-12-11T05:00:00.000Z',
    receiptNumber: receipt,
    createdByUserId: user.id,
  };
  const first = await l.insertLedgerEntry(entry);
  const again = await l.insertLedgerEntry({ ...entry, receiptNumber: 'HMSJD-202612-0099' });
  assert.equal(again.id, first.id, 'the same event must not record twice');
  assert.equal((await l.listLedgerEntries(inst.id)).length, 1);
  assert.equal(await l.getFundBalance(inst.id, general.id), 150000);
  assert.equal(first.businessDate, '2026-12-11');

  const rev = await l.insertLedgerEntry({
    ...entry,
    entryKind: 'reversal',
    amountPaise: toPaise(-50000),
    reversesEntryId: first.id,
    clientEventId: null,
    reason: 'wrong amount',
  });
  assert.equal(await l.hasReversalForEntry(inst.id, first.id), true);
  assert.equal(await l.getFundBalance(inst.id, general.id), 100000);
  await assert.rejects(
    l.insertLedgerEntry({
      ...entry,
      entryKind: 'reversal',
      clientEventId: null,
      reversesEntryId: first.id,
      amountPaise: toPaise(-50000),
    }),
  );

  // Append-only: the API role cannot update or delete a ledger row, even inside its own mosque.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.institution_id', $1, true)`, [inst.id]);
    await assert.rejects(client.query('UPDATE ledger_entry SET amount_paise = 1 WHERE id = $1', [rev.id]));
    await client.query('ROLLBACK');
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.institution_id', $1, true)`, [inst.id]);
    await assert.rejects(client.query('DELETE FROM ledger_entry WHERE id = $1', [first.id]));
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }

  const other = await mosque('Ledger Other', `uo-${randomUUID()}`, '+15550000022');
  assert.equal(await l.findEntryById(other.inst.id, first.id), null);
  assert.equal(await l.findFundById(other.inst.id, general.id), null);
  assert.equal(await l.findEntryByClientEventId(other.inst.id, eventId), null);

  assert.equal(await l.findIdempotency(inst.id, 'k'), null);
  await l.saveIdempotency({
    institutionId: inst.id,
    key: 'k',
    requestHash: 'h',
    statusCode: 201,
    responseBody: { a: 1 },
  });
  assert.deepEqual((await l.findIdempotency(inst.id, 'k'))?.responseBody, { a: 1 });
  assert.equal(await l.findIdempotency(other.inst.id, 'k'), null);
});

test('P5-1: the whole API works on PostgreSQL: chanda, cash count, voucher with two approvals, transfer, report', {
  skip,
}, async () => {
  const s = stores;
  const { inst } = await mosque('Flow Mosque', 'pres-flow', '+15550000001');
  const treasUser = await s.memberStore.upsertUser('treas-flow', '+15550000002');
  await s.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: treasUser.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  const commUser = await s.memberStore.upsertUser('comm-flow', '+15550000003');
  await s.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: commUser.id,
    role: 'committee',
    canApproveVouchers: true,
  });

  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...s });
  const h = (uid: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer test:${uid}`,
    'x-institution-id': inst.id,
    ...extra,
  });
  try {
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me/memberships',
      headers: { authorization: 'Bearer test:treas-flow' },
    });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().memberships[0].institutionName, 'Flow Mosque');

    const hh = await app.inject({
      method: 'POST',
      url: '/api/v1/households',
      headers: h('treas-flow'),
      payload: { headName: 'Karim', lane: 'L1', houseOrLandmark: '7', pledgePaise: 100000 },
    });
    assert.equal(hh.statusCode, 201, hh.body);

    const eventId = randomUUID();
    const chanda = {
      method: 'POST' as const,
      url: '/api/v1/ledger/entries',
      headers: h('treas-flow', { 'idempotency-key': `chanda-${eventId}` }),
      payload: {
        fundCode: 'general',
        amountPaise: 2_000_000,
        entryKind: 'chanda',
        householdId: hh.json().household.id,
        clientEventId: eventId,
        businessDate: '2026-12-11',
      },
    };
    const c1 = await app.inject(chanda);
    assert.equal(c1.statusCode, 201, c1.body);
    const c2 = await app.inject(chanda);
    assert.ok(c2.statusCode === 200 || c2.statusCode === 201, c2.body);
    const entries = await s.ledgerStore.listLedgerEntries(inst.id);
    assert.equal(entries.length, 1, 'a repeated send records once');

    const photo = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h('treas-flow', { 'content-type': 'image/jpeg', 'idempotency-key': 'photo-1' }),
      payload: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]),
    });
    assert.equal(photo.statusCode, 201, photo.body);

    const v = await app.inject({
      method: 'POST',
      url: '/api/v1/vouchers',
      headers: h('treas-flow', { 'idempotency-key': 'v-1' }),
      payload: {
        fundCode: 'general',
        amountPaise: 600_000,
        purpose: 'repairs',
        isWelfare: false,
        billPhotoRef: photo.json().billPhoto.ref,
        paid: false,
        businessDate: '2026-12-11',
      },
    });
    assert.equal(v.statusCode, 201, v.body);
    const vid = v.json().voucher.id;
    const d1 = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${vid}/decide`,
      headers: h('pres-flow'),
      payload: { decision: 'approved' },
    });
    assert.equal(d1.json().voucher.status, 'awaiting_approval');
    const d2 = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${vid}/decide`,
      headers: h('comm-flow'),
      payload: { decision: 'approved' },
    });
    assert.equal(d2.statusCode, 200, d2.body);
    assert.equal(d2.json().voucher.status, 'approved');
    const general = await s.ledgerStore.findFundByCode(inst.id, 'general');
    assert.ok(general);
    const generalId = general.id;
    assert.equal(await s.ledgerStore.getFundBalance(inst.id, generalId), 1_400_000);

    const cash = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: h('treas-flow', { 'idempotency-key': 'cc-1' }),
      payload: {
        fundCode: 'general',
        sourceKind: 'jummah',
        recorderName: 'Ali',
        witness1Name: 'Imran',
        witness2Name: 'Bilal',
        denominations: [{ denominationPaise: 50000, count: 12 }],
        businessDate: '2026-12-11',
      },
    });
    assert.equal(cash.statusCode, 201, cash.body);
    assert.equal(await s.ledgerStore.getFundBalance(inst.id, generalId), 1_400_000 + 600_000);

    const zakatOut = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: h('treas-flow', { 'idempotency-key': 't-0' }),
      payload: {
        fromFundCode: 'zakat',
        toFundCode: 'general',
        amountPaise: 10000,
        reason: 'no',
        businessDate: '2026-12-11',
      },
    });
    assert.equal(zakatOut.statusCode, 403);
    assert.equal(zakatOut.json().code, 'RESTRICTED_FUND_TRANSFER');

    const t = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: h('treas-flow', { 'idempotency-key': 't-1' }),
      payload: {
        fromFundCode: 'general',
        toFundCode: 'property_income',
        amountPaise: 50000,
        reason: 'maintenance',
        businessDate: '2026-12-11',
      },
    });
    assert.equal(t.statusCode, 201, t.body);
    const tid = t.json().transfer.id;
    const t1 = await app.inject({
      method: 'POST',
      url: `/api/v1/transfers/${tid}/decide`,
      headers: h('pres-flow'),
      payload: { decision: 'approved' },
    });
    assert.equal(t1.json().transfer.status, 'awaiting_approval');
    const t2 = await app.inject({
      method: 'POST',
      url: `/api/v1/transfers/${tid}/decide`,
      headers: h('comm-flow'),
      payload: { decision: 'approved' },
    });
    assert.equal(t2.json().transfer.status, 'approved');
    const list = await app.inject({ method: 'GET', url: '/api/v1/transfers', headers: h('treas-flow') });
    assert.equal(list.json().transfers.length, 1);

    const pub = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-12/publish',
      headers: h('pres-flow'),
      payload: { institutionName: 'Flow Mosque' },
    });
    assert.equal(pub.statusCode, 201, pub.body);
    const open = await app.inject({ method: 'GET', url: `/api/v1/public/reports/${inst.id}/2026-12` });
    assert.equal(open.statusCode, 200, open.body);
    assert.equal(open.json().report.yearMonth, '2026-12');

    // Every change left an audit row, and the audit trail cannot be edited.
    const audit = await withTenantTransaction(pool, inst.id, (c) =>
      c.query('SELECT action FROM audit_event ORDER BY created_at'),
    );
    const actions = audit.rows.map((r) => r.action as string);
    assert.ok(actions.length >= 6, `expected audit rows, got ${actions.join(',')}`);
    await assert.rejects(withTenantTransaction(pool, inst.id, (c) => c.query('DELETE FROM audit_event')));
  } finally {
    await app.close();
  }
});

class FailingIdempotencyLedgerStore extends PgLedgerStore {
  override async saveIdempotency(): Promise<void> {
    throw new Error('simulated crash after the ledger entry was written');
  }
}

class FailingVoucherUpdatePhase2Store extends PgPhase2Store {
  override async updateVoucher(): Promise<never> {
    throw new Error('simulated crash after the ledger entry was written');
  }
}

async function countRows(institutionId: string, table: string): Promise<number> {
  const res = await withTenantTransaction(pool, institutionId, (c) =>
    c.query(`SELECT count(*)::int AS n FROM ${table}`),
  );
  return res.rows[0].n as number;
}

test('P5-2 / E-SYNC: a crash in the middle of recording a chanda entry saves nothing, and the retry records it once', {
  skip,
}, async () => {
  const { inst } = await mosque('Atomic Chanda', 'pres-atomic-1', '+15551110001');
  const treasUser = await stores.memberStore.upsertUser('treas-atomic-1', '+15551110002');
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: treasUser.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  const headers = { authorization: 'Bearer test:treas-atomic-1', 'x-institution-id': inst.id };
  const eventId = randomUUID();
  const request = {
    method: 'POST' as const,
    url: '/api/v1/ledger/entries',
    headers: { ...headers, 'idempotency-key': `chanda-${eventId}` },
    payload: {
      fundCode: 'general',
      amountPaise: 700_000,
      entryKind: 'chanda',
      clientEventId: eventId,
      businessDate: '2026-12-11',
    },
  };

  const crashing = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ...stores,
    ledgerStore: new FailingIdempotencyLedgerStore(pool),
  });
  try {
    const failed = await crashing.inject(request);
    assert.equal(failed.statusCode, 500);
  } finally {
    await crashing.close();
  }
  assert.equal(await countRows(inst.id, 'ledger_entry'), 0, 'no half-written entry');
  assert.equal(await countRows(inst.id, 'audit_event'), 0, 'no audit row for work that was undone');

  const healthy = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  try {
    const retry = await healthy.inject(request);
    assert.equal(retry.statusCode, 201, retry.body);
    const again = await healthy.inject(request);
    assert.ok(again.statusCode === 200 || again.statusCode === 201);
  } finally {
    await healthy.close();
  }
  assert.equal(await countRows(inst.id, 'ledger_entry'), 1);
});

test('P5-2 / E-VCH, E-FIN: a crash after the voucher payment is written undoes the payment and the approval', {
  skip,
}, async () => {
  const { inst } = await mosque('Atomic Voucher', 'pres-atomic-2', '+15551120001');
  const treasUser = await stores.memberStore.upsertUser('treas-atomic-2', '+15551120002');
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: treasUser.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  const commUser = await stores.memberStore.upsertUser('comm-atomic-2', '+15551120003');
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: commUser.id,
    role: 'committee',
    canApproveVouchers: true,
  });
  const h = (uid: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer test:${uid}`,
    'x-institution-id': inst.id,
    ...extra,
  });

  const good = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  const general = await stores.ledgerStore.findFundByCode(inst.id, 'general');
  assert.ok(general);
  await stores.ledgerStore.setOpeningBalance(inst.id, general.id, toPaise(5_000_000), new Date().toISOString());
  try {
    const photo = await good.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h('treas-atomic-2', { 'content-type': 'image/jpeg', 'idempotency-key': 'photo-a2' }),
      payload: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]),
    });
    const v = await good.inject({
      method: 'POST',
      url: '/api/v1/vouchers',
      headers: h('treas-atomic-2', { 'idempotency-key': 'v-a2' }),
      payload: {
        fundCode: 'general',
        amountPaise: 600_000,
        purpose: 'repairs',
        isWelfare: false,
        billPhotoRef: photo.json().billPhoto.ref,
        paid: false,
        businessDate: '2026-12-11',
      },
    });
    assert.equal(v.statusCode, 201, v.body);
    const vid = v.json().voucher.id;
    const first = await good.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${vid}/decide`,
      headers: h('pres-atomic-2'),
      payload: { decision: 'approved' },
    });
    assert.equal(first.json().voucher.status, 'awaiting_approval');

    const approvalsBefore = await countRows(inst.id, 'voucher_approval');
    const auditBefore = await countRows(inst.id, 'audit_event');

    const crashing = await buildApp({
      nodeEnv: 'test',
      allowTestTokens: true,
      ...stores,
      phase2Store: new FailingVoucherUpdatePhase2Store(pool),
    });
    try {
      const failed = await crashing.inject({
        method: 'POST',
        url: `/api/v1/vouchers/${vid}/decide`,
        headers: h('comm-atomic-2'),
        payload: { decision: 'approved' },
      });
      assert.equal(failed.statusCode, 500);
    } finally {
      await crashing.close();
    }
    assert.equal(
      await stores.ledgerStore.getFundBalance(inst.id, general.id),
      5_000_000,
      'the payment was not recorded',
    );
    assert.equal(await countRows(inst.id, 'voucher_approval'), approvalsBefore, 'the second approval was undone');
    assert.equal(await countRows(inst.id, 'audit_event'), auditBefore);

    // Retrying the same approval now works and pays exactly once.
    const retry = await good.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${vid}/decide`,
      headers: h('comm-atomic-2'),
      payload: { decision: 'approved' },
    });
    assert.equal(retry.statusCode, 200, retry.body);
    assert.equal(retry.json().voucher.status, 'approved');
    assert.equal(await stores.ledgerStore.getFundBalance(inst.id, general.id), 4_400_000);
  } finally {
    await good.close();
  }
});

test('P5-2: a request that answers with an error status leaves no partial writes', { skip }, async () => {
  const { inst } = await mosque('Atomic Reject', 'pres-atomic-3', '+15551130001');
  const treasUser = await stores.memberStore.upsertUser('treas-atomic-3', '+15551130002');
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: treasUser.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  try {
    // Zakat is restricted: a transfer out is refused with 403 and nothing about it is stored.
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: { authorization: 'Bearer test:treas-atomic-3', 'x-institution-id': inst.id, 'idempotency-key': 't-a3' },
      payload: {
        fromFundCode: 'zakat',
        toFundCode: 'general',
        amountPaise: 10000,
        reason: 'no',
        businessDate: '2026-12-11',
      },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(await countRows(inst.id, 'fund_transfer'), 0);
    assert.equal(await countRows(inst.id, 'idempotency_record'), 0);
  } finally {
    await app.close();
  }
});

test('P1/P2 completion on PostgreSQL: settings, voucher revision, money returned, signed cash count history', {
  skip,
}, async () => {
  const { inst } = await mosque('Completion Mosque', 'pres-done', '+15551140001');
  const treasUser = await stores.memberStore.upsertUser('treas-done', '+15551140002');
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: treasUser.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  const h = (uid: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer test:${uid}`,
    'x-institution-id': inst.id,
    ...extra,
  });
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  const general = await stores.ledgerStore.findFundByCode(inst.id, 'general');
  assert.ok(general);
  await stores.ledgerStore.setOpeningBalance(inst.id, general.id, toPaise(5_000_000), new Date().toISOString());
  try {
    const set = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      headers: h('pres-done'),
      payload: { voucherThresholdPaise: 300_000, hijriAdjustDays: -1 },
    });
    assert.equal(set.statusCode, 200, set.body);
    const got = await app.inject({ method: 'GET', url: '/api/v1/settings', headers: h('treas-done') });
    assert.deepEqual(got.json().settings, { hijriAdjustDays: -1, voucherThresholdPaise: 300_000 });
    const denied = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      headers: h('treas-done'),
      payload: { hijriAdjustDays: 1 },
    });
    assert.equal(denied.statusCode, 403);

    const photo = await app.inject({
      method: 'POST',
      url: '/api/v1/bill-photos',
      headers: h('treas-done', { 'content-type': 'image/jpeg', 'idempotency-key': 'photo-done' }),
      payload: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]),
    });
    const ref = photo.json().billPhoto.ref;
    const create = (key: string, amountPaise: number, paid: boolean) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/vouchers',
        headers: h('treas-done', { 'idempotency-key': key }),
        payload: {
          fundCode: 'general',
          amountPaise,
          purpose: 'repairs',
          billPhotoRef: ref,
          paid,
          businessDate: '2026-12-11',
        },
      });

    const v = (await create('v-done-1', 400_000, false)).json().voucher;
    assert.equal(v.requiredApprovals, 2, 'the saved threshold is used');
    const d1 = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${v.id}/decide`,
      headers: h('pres-done'),
      payload: { decision: 'approved' },
    });
    assert.equal(d1.statusCode, 200);
    const edit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/vouchers/${v.id}`,
      headers: h('treas-done'),
      payload: { amountPaise: 250_000, purpose: 'cleaning' },
    });
    assert.equal(edit.statusCode, 200, edit.body);
    assert.equal(edit.json().voucher.version, 2);
    assert.equal(edit.json().voucher.requiredApprovals, 1);
    const detail = await app.inject({ method: 'GET', url: `/api/v1/vouchers/${v.id}`, headers: h('pres-done') });
    assert.equal(detail.json().approvedCount, 0);
    assert.equal(detail.json().voucher.purpose, 'cleaning');

    const paid = (await create('v-done-2', 200_000, true)).json().voucher;
    assert.equal(await stores.ledgerStore.getFundBalance(inst.id, general.id), 4_800_000);
    const rej = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${paid.id}/decide`,
      headers: h('pres-done'),
      payload: { decision: 'rejected' },
    });
    assert.equal(rej.json().voucher.status, 'rejected_paid_flagged');
    const back = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${paid.id}/money-returned`,
      headers: h('treas-done', { 'idempotency-key': 'ret-1' }),
      payload: { businessDate: '2026-12-12' },
    });
    assert.equal(back.statusCode, 200, back.body);
    assert.equal(back.json().voucher.status, 'rejected');
    assert.equal(await stores.ledgerStore.getFundBalance(inst.id, general.id), 5_000_000);

    const strokes = [
      [
        [10, 20],
        [300, 400],
      ],
    ];
    const cc = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: h('treas-done', { 'idempotency-key': 'cc-done' }),
      payload: {
        fundCode: 'general',
        sourceKind: 'golak',
        recorderName: 'Ali',
        witness1Name: 'Imran',
        witness2Name: 'Bilal',
        denominations: [{ denominationPaise: 10_000, count: 5 }],
        businessDate: '2026-12-11',
        witnessSignatures: { witness1: strokes, witness2: null },
      },
    });
    assert.equal(cc.statusCode, 201, cc.body);
    const hist = await app.inject({ method: 'GET', url: '/api/v1/cash-counts', headers: h('pres-done') });
    assert.equal(hist.json().cashCounts.length, 1);
    assert.deepEqual(hist.json().cashCounts[0].witnessSignatures, { witness1: strokes, witness2: null });
    assert.equal(hist.json().cashCounts[0].totalPaise, 50_000);
  } finally {
    await app.close();
  }
});

test('F-4 / F-10 on PostgreSQL: opening balance and cash count reversal wait for the president, then apply once', {
  skip,
}, async () => {
  const { inst } = await mosque('Corrections Mosque', 'pres-corr', '+15551150001');
  const treasUser = await stores.memberStore.upsertUser('treas-corr', '+15551150002');
  await stores.memberStore.upsertMembership({
    institutionId: inst.id,
    appUserId: treasUser.id,
    role: 'treasurer',
    canApproveVouchers: false,
  });
  const h = (uid: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer test:${uid}`,
    'x-institution-id': inst.id,
    ...extra,
  });
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  try {
    const proposed = await app.inject({
      method: 'POST',
      url: '/api/v1/funds/general/opening-balance',
      headers: h('treas-corr'),
      payload: { openingBalancePaise: 700_000 },
    });
    assert.equal(proposed.statusCode, 202, proposed.body);
    const general = await stores.ledgerStore.findFundByCode(inst.id, 'general');
    assert.equal(general?.openingBalanceSetAt, null, 'not applied while waiting');
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/funds/general/opening-balance',
      headers: h('treas-corr'),
      payload: { openingBalancePaise: 1 },
    });
    assert.equal(dup.statusCode, 409);
    const denied = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/corrections/${proposed.json().request.id}/decision`,
      headers: h('treas-corr'),
      payload: { decision: 'approved' },
    });
    assert.equal(denied.statusCode, 403);
    const ok = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/corrections/${proposed.json().request.id}/decision`,
      headers: h('pres-corr'),
      payload: { decision: 'approved' },
    });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(await stores.ledgerStore.getFundBalance(inst.id, general?.id ?? ''), 700_000);

    const cash = await app.inject({
      method: 'POST',
      url: '/api/v1/ledger/entries',
      headers: h('treas-corr', { 'idempotency-key': 'corr-cash' }),
      payload: { fundCode: 'general', entryKind: 'cash_count', amountPaise: 100_000, businessDate: '2026-12-12' },
    });
    const entryId = cash.json().entry.id;
    const ask = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/entries/${entryId}/reverse`,
      headers: h('treas-corr', { 'idempotency-key': 'corr-rev' }),
      payload: { reason: 'Counted twice', businessDate: '2026-12-12' },
    });
    assert.equal(ask.statusCode, 202, ask.body);
    assert.equal(await stores.ledgerStore.getFundBalance(inst.id, general?.id ?? ''), 800_000);
    const approve = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/corrections/${ask.json().request.id}/decision`,
      headers: h('pres-corr'),
      payload: { decision: 'approved' },
    });
    assert.equal(approve.statusCode, 200, approve.body);
    assert.equal(await stores.ledgerStore.getFundBalance(inst.id, general?.id ?? ''), 700_000);
    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/ledger/corrections/${ask.json().request.id}/decision`,
      headers: h('pres-corr'),
      payload: { decision: 'approved' },
    });
    assert.equal(again.statusCode, 409);
    const reversals = (await stores.ledgerStore.listLedgerEntries(inst.id)).filter(
      (e) => e.reversesEntryId === entryId,
    );
    assert.equal(reversals.length, 1, 'reversed once');

    // Another mosque's president sees none of it.
    const { inst: other } = await mosque('Other Corr Mosque', 'pres-other', '+15551150003');
    const theirs = await app.inject({
      method: 'GET',
      url: '/api/v1/ledger/corrections',
      headers: { authorization: 'Bearer test:pres-other', 'x-institution-id': other.id },
    });
    assert.equal(theirs.json().corrections.length, 0);
  } finally {
    await app.close();
  }
});

test('registration / E-TEN, E-AUD: register creates a pending mosque and president, blocks duplicates, status is audited', {
  skip,
}, async () => {
  const s = stores.memberStore;
  const uid = `reg-${randomUUID()}`;
  const phone = '+15550200001';
  const { institution, membership } = await s.registerInstitution({
    name: 'Reg Mosque',
    town: 'Testville',
    firebaseUid: uid,
    phoneE164: phone,
  });
  assert.equal(institution.status, 'pending');
  assert.equal(membership.role, 'president');
  assert.equal(membership.canApproveVouchers, true);
  assert.equal((await s.findInstitution(institution.id))?.status, 'pending');
  assert.equal((await s.listActiveMembershipsForUser(uid)).length, 1);

  await assert.rejects(
    s.registerInstitution({ name: 'Second', town: 'T', firebaseUid: uid, phoneE164: phone }),
    (e: { code?: string; statusCode?: number }) => e.code === 'ALREADY_MEMBER' && e.statusCode === 409,
  );

  const other = await s.createInstitution('Inviting Mosque');
  await s.createInvite({
    institutionId: other.id,
    phoneE164: '+15550200002',
    role: 'treasurer',
    canApproveVouchers: false,
    invitedByUserId: null,
  });
  await assert.rejects(
    s.registerInstitution({ name: 'Third', town: 'T', firebaseUid: `reg-${randomUUID()}`, phoneE164: '+15550200002' }),
    (e: { code?: string; statusCode?: number }) => e.code === 'INVITE_PENDING' && e.statusCode === 409,
  );

  await s.setInstitutionStatus(institution.id, 'rejected', 'not a masjid', uid);
  const found = await s.findInstitution(institution.id);
  assert.equal(found?.status, 'rejected');
  assert.equal(found?.statusReason, 'not a masjid');
  await s.setInstitutionStatus(institution.id, 'verified', null, uid);
  assert.equal((await s.findInstitution(institution.id))?.status, 'verified');
  assert.equal((await s.createInstitution('Seed')).status, 'verified');

  const actions = await withTenantTransaction(pool, institution.id, async (c) => {
    const { rows } = await c.query<{ action: string }>(
      'SELECT action FROM audit_event WHERE institution_id = $1 ORDER BY created_at',
      [institution.id],
    );
    return rows.map((r) => r.action);
  });
  assert.deepEqual(actions, ['institution.register', 'institution.reject', 'institution.verify']);
});

test('Task 5 / E-TEN, E-PRIV: verification documents on PostgreSQL stay inside one mosque and out of public output', {
  skip,
}, async () => {
  const phoneA = '+15550300001';
  const phoneB = '+15550300002';
  const uidA = `vd-a-${randomUUID()}`;
  const uidB = `vd-b-${randomUUID()}`;
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  const hdr = (uid: string, phone: string, inst?: string) => ({
    authorization: `Bearer test:${uid}|${phone}`,
    ...(inst ? { 'x-institution-id': inst } : {}),
  });
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80, 9)]);
  try {
    const ids: string[] = [];
    for (const [uid, phone, name] of [
      [uidA, phoneA, 'Doc Mosque A'],
      [uidB, phoneB, 'Doc Mosque B'],
    ] as const) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/institutions',
        headers: hdr(uid, phone),
        payload: { name, town: 'Pune' },
      });
      assert.equal(r.statusCode, 201, r.body);
      ids.push(r.json().institution.id);
    }
    const [idA, idB] = ids;

    const up = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/documents?kind=registration_certificate',
      headers: { ...hdr(uidA, phoneA, idA), 'content-type': 'image/jpeg', 'idempotency-key': 'pg-doc-1' },
      payload: JPEG,
    });
    assert.equal(up.statusCode, 201, up.body);
    const docId = up.json().document.id;
    const retry = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/documents?kind=registration_certificate',
      headers: { ...hdr(uidA, phoneA, idA), 'content-type': 'image/jpeg', 'idempotency-key': 'pg-doc-1' },
      payload: JPEG,
    });
    assert.equal(retry.statusCode, 200, retry.body);
    assert.equal(retry.json().document.id, docId);
    const audits = await withTenantTransaction(pool, idA, async (c) => {
      const { rows } = await c.query<{ action: string; metadata: unknown }>(
        "SELECT action, metadata FROM audit_event WHERE institution_id = $1 AND action = 'verification.document_upload'",
        [idA],
      );
      return rows;
    });
    assert.equal(audits.length, 1, 'a retry adds no second audit row');
    assert.deepEqual(Object.keys(audits[0].metadata as object).sort(), ['byteSize', 'contentType', 'kind']);

    const none = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/submit',
      headers: hdr(uidB, phoneB, idB),
      payload: {},
    });
    assert.equal(none.statusCode, 409);
    const sub = await app.inject({
      method: 'POST',
      url: '/api/v1/verification/submit',
      headers: hdr(uidA, phoneA, idA),
      payload: {},
    });
    assert.equal(sub.statusCode, 200, sub.body);
    const state = (
      await app.inject({ method: 'GET', url: '/api/v1/verification', headers: hdr(uidA, phoneA, idA) })
    ).json();
    assert.equal(state.submitted, true);
    assert.equal(state.documents.length, 1);
    const stateB = (
      await app.inject({ method: 'GET', url: '/api/v1/verification', headers: hdr(uidB, phoneB, idB) })
    ).json();
    assert.equal(stateB.documents.length, 0);
    const cross = await app.inject({
      method: 'GET',
      url: `/api/v1/verification/documents/${docId}`,
      headers: hdr(uidB, phoneB, idB),
    });
    assert.equal(cross.statusCode, 404);

    // Row-level security: a query scoped to B cannot see A's rows even when it asks for them.
    const leaked = await withTenantTransaction(pool, idB, async (c) => {
      const { rows } = await c.query('SELECT id FROM verification_document WHERE institution_id = $1', [idA]);
      return rows.length;
    });
    assert.equal(leaked, 0);

    // A pending masjid's public report route answers exactly like an unknown id.
    const strip = (b: string) => b.replace(/"requestId":"[^"]*"/, '"requestId":"-"');
    const unknown = await app.inject({
      method: 'GET',
      url: `/api/v1/public/reports/${randomUUID()}/2026-11`,
    });
    const pending = await app.inject({ method: 'GET', url: `/api/v1/public/reports/${idA}/2026-11` });
    assert.equal(pending.statusCode, 404);
    assert.equal(strip(pending.body), strip(unknown.body));
  } finally {
    await app.close();
  }
});

test('Task 6 / E-TEN, E-AUD: the owner queue, document read, decision and requeue work on PostgreSQL under RLS', {
  skip,
}, async () => {
  const ownerPhone = '+15550400099';
  const owner = { authorization: `Bearer fake:pv-owner-${randomUUID()}|${ownerPhone}` };
  // Owner phones and test tokens may never be on together, so this app verifies a stand-in token.
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: false,
    tokenVerifier: async (token: string) => {
      if (!token.startsWith('fake:')) throw new Error('bad token');
      const [uid, phoneNumber] = token.slice(5).split('|');
      return { uid, phoneNumber };
    },
    ...stores,
    platformOwnerPhones: [ownerPhone],
  });
  const pres = [
    [`pv-a-${randomUUID()}`, '+15550400001'],
    [`pv-b-${randomUUID()}`, '+15550400002'],
  ] as const;
  const hdr = (i: number, inst?: string) => ({
    authorization: `Bearer fake:${pres[i][0]}|${pres[i][1]}`,
    ...(inst ? { 'x-institution-id': inst } : {}),
  });
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(90, 4)]);
  const queueIds = async () => {
    const r = await app.inject({ method: 'GET', url: '/api/v1/platform/verifications?status=pending', headers: owner });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().items.map((i: { id: string }) => i.id) as string[];
  };
  try {
    const ids: string[] = [];
    for (const i of [0, 1]) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/institutions',
        headers: hdr(i),
        payload: { name: `Owner Flow ${i}`, town: 'Nashik' },
      });
      assert.equal(r.statusCode, 201, r.body);
      ids.push(r.json().institution.id);
    }
    const [idA, idB] = ids;
    const upload = async (i: number, inst: string) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/verification/documents?kind=president_id',
        headers: { ...hdr(i, inst), 'content-type': 'image/jpeg', 'idempotency-key': randomUUID() },
        payload: JPEG,
      });
      assert.equal(r.statusCode, 201, r.body);
      return r.json().document.id as string;
    };
    const submit = async (i: number, inst: string) =>
      assert.equal(
        (await app.inject({ method: 'POST', url: '/api/v1/verification/submit', headers: hdr(i, inst) })).statusCode,
        200,
      );
    const docA = await upload(0, idA);
    const docB = await upload(1, idB);
    await submit(0, idA);
    await submit(1, idB);

    // The queue lists both masjids (each read in its own masjid-scoped transaction), facts only.
    const q = await app.inject({ method: 'GET', url: '/api/v1/platform/verifications?status=pending', headers: owner });
    const mine = q.json().items.filter((i: { id: string }) => ids.includes(i.id));
    assert.equal(mine.length, 2);
    assert.equal(mine[0].town, 'Nashik');
    assert.ok(!/blob|\+1555/.test(q.body));
    // The owner reads a document from each masjid; a president cannot use the platform route.
    for (const id of [docA, docB]) {
      const r = await app.inject({ method: 'GET', url: `/api/v1/platform/documents/${id}`, headers: owner });
      assert.equal(r.statusCode, 200);
      assert.deepEqual(r.rawPayload, JPEG);
    }
    const asPres = await app.inject({ method: 'GET', url: `/api/v1/platform/documents/${docB}`, headers: hdr(0, idA) });
    assert.equal(asPres.statusCode, 403);
    const presDecides = await app.inject({
      method: 'POST',
      url: `/api/v1/platform/institutions/${idA}/decision`,
      headers: hdr(0, idA),
      payload: { decision: 'verified' },
    });
    assert.equal(presDecides.statusCode, 403);

    // Reject A; it leaves the queue, the president sees the reason, the audit names the owner.
    const rej = await app.inject({
      method: 'POST',
      url: `/api/v1/platform/institutions/${idA}/decision`,
      headers: owner,
      payload: { decision: 'rejected', reason: 'Photo is blurred' },
    });
    assert.equal(rej.statusCode, 200, rej.body);
    let queued = await queueIds();
    assert.ok(!queued.includes(idA));
    assert.ok(queued.includes(idB));
    const seen = (await app.inject({ method: 'GET', url: '/api/v1/verification', headers: hdr(0, idA) })).json();
    assert.equal(seen.status, 'rejected');
    assert.equal(seen.statusReason, 'Photo is blurred');
    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/platform/institutions/${idA}/decision`,
      headers: owner,
      payload: { decision: 'verified' },
    });
    assert.equal(again.statusCode, 409);
    assert.equal(again.json().code, 'NOT_SUBMITTED');

    // The president uploads again and resubmits: A is back in the queue.
    await upload(0, idA);
    await submit(0, idA);
    queued = await queueIds();
    assert.ok(queued.includes(idA), 'a resubmitted masjid is listed again');

    const ok = await app.inject({
      method: 'POST',
      url: `/api/v1/platform/institutions/${idA}/decision`,
      headers: owner,
      payload: { decision: 'verified' },
    });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal((await stores.memberStore.findInstitution(idA))?.status, 'verified');
    assert.equal((await stores.memberStore.findInstitution(idA))?.statusReason, null);
    const publish = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/2026-11/publish',
      headers: hdr(0, idA),
      payload: {},
    });
    assert.equal(publish.statusCode, 201, publish.body);

    const audits = await withTenantTransaction(pool, idA, async (c) => {
      const { rows } = await c.query<{ action: string; firebase_uid: string; metadata: { reason: string | null } }>(
        `SELECT a.action, u.firebase_uid, a.metadata FROM audit_event a JOIN app_user u ON u.id = a.actor_user_id
         WHERE a.institution_id = $1 AND a.action IN ('institution.verify', 'institution.reject') ORDER BY a.created_at`,
        [idA],
      );
      return rows;
    });
    assert.deepEqual(
      audits.map((a) => a.action),
      ['institution.reject', 'institution.verify'],
    );
    assert.ok(audits.every((a) => a.firebase_uid.startsWith('pv-owner-')));
    assert.equal(audits[0].metadata.reason, 'Photo is blurred');

    // The CLI decides B directly on the database, audited as the fixed CLI actor.
    const { runVerifyCli } = await import('../src/cli/verify.ts');
    await runVerifyCli(['reject', idB, 'Name', 'does', 'not', 'match'], {
      memberStore: stores.memberStore,
      verificationStore: stores.verificationStore,
      unitOfWork: stores.unitOfWork,
      print: () => {},
    });
    const b = await stores.memberStore.findInstitution(idB);
    assert.equal(b?.status, 'rejected');
    assert.equal(b?.statusReason, 'Name does not match');
    const cliAudit = await withTenantTransaction(pool, idB, async (c) => {
      const { rows } = await c.query<{ firebase_uid: string }>(
        `SELECT u.firebase_uid FROM audit_event a JOIN app_user u ON u.id = a.actor_user_id
         WHERE a.institution_id = $1 AND a.action = 'institution.reject'`,
        [idB],
      );
      return rows;
    });
    assert.deepEqual(cliAudit, [{ firebase_uid: 'platform-owner-cli' }]);
    assert.ok(!(await queueIds()).includes(idB));
  } finally {
    await app.close();
  }
});

test('claim / E-AUD: one audit row per claim inside the claim transaction; a failed audit write rolls the claim back', {
  skip,
}, async () => {
  const s = stores.memberStore;
  const { inst, user } = await mosque('Claim Audit', `pres-${randomUUID()}`, rnd());
  const base = { institutionId: inst.id, actorUserId: user.id };
  const countClaims = () =>
    withTenantTransaction(pool, inst.id, async (c) => {
      const { rows } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_event WHERE institution_id = $1 AND action = 'member.invite_claimed'`,
        [inst.id],
      );
      return rows[0].n;
    });

  const phone = rnd();
  await inviteMember(s, { ...base, phoneE164: phone, role: 'treasurer' });
  const joined = await claimInvitesOnSignIn(s, { firebaseUid: `u-${randomUUID()}`, phoneE164: phone });
  assert.equal(joined.length, 1);
  assert.equal(await countClaims(), 1);

  // Make the audit insert fail: the membership and the accepted invite must roll back with it.
  const admin = new pg.Client({ connectionString: testUrl });
  await admin.connect();
  await admin.query(`CREATE FUNCTION fail_claim_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.action = 'member.invite_claimed' THEN RAISE EXCEPTION 'audit down'; END IF; RETURN NEW; END $$`);
  await admin.query(
    'CREATE TRIGGER fail_claim_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION fail_claim_audit()',
  );
  try {
    const phone2 = rnd();
    const invite = await inviteMember(s, { ...base, phoneE164: phone2, role: 'treasurer' });
    const uid2 = `u-${randomUUID()}`;
    await assert.rejects(claimInvitesOnSignIn(s, { firebaseUid: uid2, phoneE164: phone2 }));
    assert.equal((await s.listActiveMembershipsForUser(uid2)).length, 0);
    assert.equal((await s.findPendingInvite(inst.id, phone2))?.id, invite.id);
    assert.equal(await countClaims(), 1);
  } finally {
    await admin.query('DROP TRIGGER fail_claim_audit ON audit_event');
    await admin.query('DROP FUNCTION fail_claim_audit()');
    await admin.end();
  }
});

test('registration: simultaneous registrations by one uid or one phone create exactly one pending mosque', {
  skip,
}, async () => {
  const s = stores.memberStore;
  const countByPhone = async (phone: string) => {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM institution i JOIN app_user u ON u.id = i.registered_by_user_id
       WHERE u.phone_e164 = $1`,
      [phone],
    );
    return rows[0].n;
  };
  const alreadyMember = (e: { code?: string; statusCode?: number }) =>
    e.code === 'ALREADY_MEMBER' && e.statusCode === 409;

  const uid = `race-${randomUUID()}`;
  const phoneA = rnd();
  const same = await Promise.allSettled(
    [1, 2, 3].map((n) => s.registerInstitution({ name: `Race ${n}`, town: 'T', firebaseUid: uid, phoneE164: phoneA })),
  );
  assert.equal(same.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of same) if (r.status === 'rejected') assert.ok(alreadyMember(r.reason), String(r.reason));
  assert.equal(await countByPhone(phoneA), 1);

  const phoneB = rnd();
  const samePhone = await Promise.allSettled(
    [1, 2].map((n) =>
      s.registerInstitution({ name: `Phone ${n}`, town: 'T', firebaseUid: `race-${randomUUID()}`, phoneE164: phoneB }),
    ),
  );
  assert.equal(samePhone.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of samePhone) if (r.status === 'rejected') assert.ok(alreadyMember(r.reason), String(r.reason));
  assert.equal(await countByPhone(phoneB), 1);

  // Later, another uid on the same phone is refused too.
  await assert.rejects(
    s.registerInstitution({ name: 'Later', town: 'T', firebaseUid: `race-${randomUUID()}`, phoneE164: phoneB }),
    alreadyMember,
  );
});

test('E-SYNC: a 201 sent with reply.send is visible on another connection the moment the client has it', {
  skip,
}, async () => {
  const { inst } = await mosque('Commit Order', `pres-${randomUUID()}`, rnd());
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, ...stores });
  app.post('/api/v1/test/household', { config: { right: 'manage_members' } }, async (request, reply) => {
    await stores.householdStore.create({
      institutionId: inst.id,
      headName: 'Sent Head',
      lane: 'L1',
      houseOrLandmark: '1',
      phoneE164: null,
      pledgePaise: null,
      welfareFlag: false,
    });
    return reply.code(201).send({ ok: true, id: request.id });
  });
  try {
    const user = (await stores.memberStore.listMemberships(inst.id))[0];
    assert.ok(user);
    const uid = (
      await pool.query<{ firebase_uid: string }>('SELECT firebase_uid FROM app_user WHERE id = $1', [user.appUserId])
    ).rows[0].firebase_uid;
    for (let i = 1; i <= 15; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/test/household',
        headers: { authorization: `Bearer test:${uid}`, 'x-institution-id': inst.id },
      });
      assert.equal(res.statusCode, 201, res.body);
      assert.equal(await countRows(inst.id, 'household'), i, 'the answer left before the commit');
    }
  } finally {
    await app.close();
  }
});
