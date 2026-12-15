import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import pg from 'pg';
import { buildApp } from '../src/app.ts';
import { runMigrations } from '../src/db/migrate.ts';
import { createApiPool } from '../src/db/pool.ts';
import { createPgStores } from '../src/repositories/pg/index.ts';

// One whole day on a real PostgreSQL: set up a mosque, collect, count cash, spend, approve, publish, read the
// public page, and check a second mosque sees none of it. Skipped when TEST_DATABASE_URL is not set.
const ADMIN_URL = process.env.TEST_DATABASE_URL;
const skip = ADMIN_URL ? false : 'TEST_DATABASE_URL is not set';
const dbName = `hmsjd_day_${randomUUID().replaceAll('-', '').slice(0, 12)}`;

let pool: pg.Pool;
let app: Awaited<ReturnType<typeof buildApp>>;
let instId = '';
let otherId = '';
const tok: Record<string, string> = {};

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);

before(async () => {
  if (!ADMIN_URL) return;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const u = new URL(ADMIN_URL);
  u.pathname = `/${dbName}`;
  await runMigrations(u.toString());
  pool = createApiPool(u.toString());
  const stores = createPgStores(pool);
  app = await buildApp({ nodeEnv: 'development', allowTestTokens: true, ...stores });
  const mk = async (name: string, who: [string, string, string, boolean][]) => {
    const inst = await stores.memberStore.createInstitution(name);
    for (const [key, phone, role, approves] of who) {
      const user = await stores.memberStore.upsertUser(`dev-${phone}`, phone);
      await stores.memberStore.upsertMembership({
        institutionId: inst.id,
        appUserId: user.id,
        role,
        canApproveVouchers: approves,
      });
      tok[key] = `test:dev-${phone}|${phone}`;
    }
    return inst.id;
  };
  instId = await mk('Masjid Noor (Test)', [
    ['treas', '+910000000001', 'treasurer', false],
    ['pres', '+910000000002', 'president', true],
    ['comm', '+910000000003', 'committee', true],
  ]);
  otherId = await mk('Another Masjid (Test)', [['otherPres', '+910000000009', 'president', true]]);
});

after(async () => {
  if (!ADMIN_URL) return;
  await app.close();
  await pool.end();
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function call(
  who: string,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: unknown,
  extra: Record<string, string> = {},
  inst = instId,
) {
  return app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${tok[who]}`, 'x-institution-id': inst, ...extra },
    payload: payload as never,
  });
}

test('a whole day on PostgreSQL', { skip }, async () => {
  // Opening balance waits for the president (F-4), and the treasurer cannot approve it.
  const open = await call('treas', 'POST', '/api/v1/funds/general/opening-balance', { openingBalancePaise: 5000000 });
  assert.ok(open.statusCode < 300, open.body);
  const reqId = open.json().request.id;
  assert.notEqual(
    (await call('treas', 'POST', `/api/v1/ledger/corrections/${reqId}/decision`, { decision: 'approved' })).statusCode,
    200,
  );
  assert.equal(
    (await call('pres', 'POST', `/api/v1/ledger/corrections/${reqId}/decision`, { decision: 'approved' })).statusCode,
    200,
  );

  // Household and chanda; the same idempotency key sent twice records once (rule 6).
  const hh = await call('treas', 'POST', '/api/v1/households', {
    headName: 'Abdul Karim',
    lane: 'Lane 1',
    houseOrLandmark: 'House 12',
  });
  const householdId = hh.json().household.id;
  const chanda = { fundCode: 'general', entryKind: 'chanda', amountPaise: 150000, businessDate: today, householdId };
  const a = await call('treas', 'POST', '/api/v1/ledger/entries', chanda, { 'idempotency-key': 'day-chanda-1' });
  const b = await call('treas', 'POST', '/api/v1/ledger/entries', chanda, { 'idempotency-key': 'day-chanda-1' });
  assert.ok(a.statusCode < 300, a.body);
  assert.equal(b.json().entry.id, a.json().entry.id);
  const entries = (await call('treas', 'GET', '/api/v1/ledger')).json().entries;
  assert.equal(entries.filter((e: { entryKind: string }) => e.entryKind === 'chanda').length, 1);

  // A voucher at or over the threshold needs two approvals; the maker cannot approve their own.
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 5)]);
  const photo = await app.inject({
    method: 'POST',
    url: '/api/v1/bill-photos',
    headers: {
      authorization: `Bearer ${tok.treas}`,
      'x-institution-id': instId,
      'content-type': 'image/jpeg',
      'idempotency-key': 'day-photo-1',
    },
    payload: jpeg,
  });
  assert.ok(photo.statusCode < 300, photo.body);
  const v = await call(
    'treas',
    'POST',
    '/api/v1/vouchers',
    {
      fundCode: 'general',
      amountPaise: 800000,
      purpose: 'Roof repair',
      billPhotoRef: photo.json().billPhoto.ref,
      paid: false,
      businessDate: today,
    },
    { 'idempotency-key': 'day-v1' },
  );
  assert.ok(v.statusCode < 300, v.body);
  const vid = v.json().voucher.id;
  assert.equal(v.json().voucher.status, 'awaiting_approval');

  // Publishing is blocked while a voucher waits (R-3).
  const blocked = await call('pres', 'POST', `/api/v1/reports/${month}/publish`, {});
  assert.ok(blocked.statusCode >= 400, 'publish must be blocked while a voucher waits');

  assert.equal(
    (await call('pres', 'POST', `/api/v1/vouchers/${vid}/decide`, { decision: 'approved' })).statusCode,
    200,
  );
  const second = await call('comm', 'POST', `/api/v1/vouchers/${vid}/decide`, { decision: 'approved' });
  assert.ok(second.statusCode < 300, second.body);
  const done = (await call('treas', 'GET', '/api/v1/vouchers'))
    .json()
    .vouchers.find((x: { id: string }) => x.id === vid);
  assert.equal(done.status, 'approved');

  // Publish, then the public page shows totals only and no names.
  const pub = await call('pres', 'POST', `/api/v1/reports/${month}/publish`, {});
  assert.ok(pub.statusCode < 300, pub.body);
  const page = await app.inject({ method: 'GET', url: `/api/v1/public/reports/${instId}/${month}` });
  assert.ok(page.statusCode < 300, page.body);
  assert.ok(!page.body.includes('Abdul Karim'), 'public output must not hold names');
  assert.ok(!page.body.includes('Roof repair'), 'public output must not hold purposes');

  // The other mosque sees nothing of this one (rule 2).
  const theirs = await call('otherPres', 'GET', '/api/v1/ledger', undefined, {}, otherId);
  assert.equal(theirs.json().entries.length, 0);
  const cross = await call('otherPres', 'GET', '/api/v1/ledger', undefined, {}, instId);
  assert.ok(cross.statusCode >= 400, 'a member of another mosque must be refused');
});
