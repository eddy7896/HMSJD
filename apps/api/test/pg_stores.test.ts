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
