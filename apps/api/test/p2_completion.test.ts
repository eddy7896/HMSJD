import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryLedgerStore } from '../src/repositories/ledgerRepository.ts';
import { InMemoryPhase2Store } from '../src/repositories/phase2Repository.ts';
import { InMemorySettingsStore } from '../src/repositories/settingsRepository.ts';

const MOSQUE = '11111111-1111-4111-8111-111111111111';

const PEOPLE: Record<string, { appUserId: string; role: 'treasurer' | 'president' | 'committee'; approve: boolean }> = {
  treas: { appUserId: 'u-treas', role: 'treasurer', approve: false },
  pres: { appUserId: 'u-pres', role: 'president', approve: true },
  comm: { appUserId: 'u-comm', role: 'committee', approve: true },
  comm2: { appUserId: 'u-comm2', role: 'committee', approve: true },
};

async function setup() {
  const ledgerStore = new InMemoryLedgerStore();
  const phase2Store = new InMemoryPhase2Store();
  const settingsStore = new InMemorySettingsStore();
  const app = await buildApp({
    nodeEnv: 'test',
    allowTestTokens: true,
    ledgerStore,
    phase2Store,
    settingsStore,
    lookupMembership: async (uid, institutionId) => {
      const p = PEOPLE[uid];
      if (!p || institutionId !== MOSQUE) return null;
      return { institutionId, appUserId: p.appUserId, role: p.role, canApproveVouchers: p.approve, active: true };
    },
  });
  const h = (uid: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer test:${uid}`,
    'x-institution-id': MOSQUE,
    ...extra,
  });
  const general = await ledgerStore.findFundByCode(MOSQUE, 'general');
  assert.ok(general);
  await ledgerStore.setOpeningBalance(MOSQUE, general.id, 5_000_000 as never, new Date().toISOString());
  let n = 0;
  const key = () => `k-${++n}`;
  const voucher = async (amountPaise: number, paid = false) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/vouchers',
      headers: h('treas', { 'idempotency-key': key() }),
      payload: {
        fundCode: 'general',
        amountPaise,
        purpose: 'repairs',
        billPhotoRef: 'photo-ref-1',
        paid,
        businessDate: '2026-12-11',
        beneficiaryName: 'Payee One',
      },
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().voucher as { id: string; version: number; requiredApprovals: number };
  };
  const decide = (uid: string, id: string, decision: 'approved' | 'rejected') =>
    app.inject({ method: 'POST', url: `/api/v1/vouchers/${id}/decide`, headers: h(uid), payload: { decision } });
  return { app, ledgerStore, phase2Store, settingsStore, h, key, voucher, decide, generalId: general.id };
}

test('V-4 / L-2: only the president changes settings; the change is audited and does not alter existing vouchers', async () => {
  const { app, settingsStore, h, voucher } = await setup();
  try {
    const before = await voucher(400_000); // under the default ₹5,000
    assert.equal(before.requiredApprovals, 1);

    const denied = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      headers: h('treas'),
      payload: { voucherThresholdPaise: 300_000 },
    });
    assert.equal(denied.statusCode, 403);

    const bad = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      headers: h('pres'),
      payload: { hijriAdjustDays: 3 },
    });
    assert.equal(bad.statusCode, 400);
    const badMoney = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      headers: h('pres'),
      payload: { voucherThresholdPaise: -5 },
    });
    assert.equal(badMoney.statusCode, 400);

    const ok = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      headers: h('pres'),
      payload: { voucherThresholdPaise: 300_000, hijriAdjustDays: 1 },
    });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.deepEqual(ok.json().settings, { hijriAdjustDays: 1, voucherThresholdPaise: 300_000 });
    assert.equal(settingsStore.audits.filter((a) => a.action === 'settings.update').length, 1);

    const read = await app.inject({ method: 'GET', url: '/api/v1/settings', headers: h('treas') });
    assert.equal(read.json().settings.hijriAdjustDays, 1);

    const after = await voucher(400_000); // now above the new threshold
    assert.equal(after.requiredApprovals, 2);
    const list = await app.inject({ method: 'GET', url: '/api/v1/vouchers', headers: h('pres') });
    const old = list.json().vouchers.find((v: { id: string }) => v.id === before.id);
    assert.equal(old.requiredApprovals, 1, 'an existing voucher keeps the approvals it was created with');
  } finally {
    await app.close();
  }
});

test('V-7: changing a voucher cancels its approvals; a paid voucher cannot be edited', async () => {
  const { app, h, voucher, decide } = await setup();
  try {
    const v = await voucher(800_000); // above ₹5,000: two approvals
    assert.equal(v.requiredApprovals, 2);
    assert.equal((await decide('pres', v.id, 'approved')).json().voucher.status, 'awaiting_approval');
    const detail = await app.inject({ method: 'GET', url: `/api/v1/vouchers/${v.id}`, headers: h('pres') });
    assert.equal(detail.json().approvedCount, 1);

    const edit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/vouchers/${v.id}`,
      headers: h('treas'),
      payload: { amountPaise: 450_000 },
    });
    assert.equal(edit.statusCode, 200, edit.body);
    assert.equal(edit.json().voucher.version, 2);
    assert.equal(edit.json().voucher.requiredApprovals, 1, 'worked out again from the threshold');

    const after = await app.inject({ method: 'GET', url: `/api/v1/vouchers/${v.id}`, headers: h('pres') });
    assert.equal(after.json().approvedCount, 0, 'the earlier approval no longer counts');
    assert.equal(after.json().voucher.amountPaise, 450_000);

    // The same president can approve the new version; the creator still cannot approve their own.
    assert.equal((await decide('treas', v.id, 'approved')).statusCode, 403);
    const approved = await decide('pres', v.id, 'approved');
    assert.equal(approved.json().voucher.status, 'approved');

    const paid = await voucher(100_000, true);
    const editPaid = await app.inject({
      method: 'PATCH',
      url: `/api/v1/vouchers/${paid.id}`,
      headers: h('treas'),
      payload: { purpose: 'other' },
    });
    assert.equal(editPaid.statusCode, 409);
    assert.equal(editPaid.json().code, 'VOUCHER_NOT_EDITABLE');

    const noRight = await app.inject({
      method: 'PATCH',
      url: `/api/v1/vouchers/${v.id}`,
      headers: h('pres'),
      payload: { purpose: 'x' },
    });
    assert.equal(noRight.statusCode, 403);
  } finally {
    await app.close();
  }
});

test('E-PRIV: voucher detail hides the payee and the bill photo from a committee member', async () => {
  const { app, h, voucher } = await setup();
  try {
    const v = await voucher(100_000);
    const asTreasurer = await app.inject({ method: 'GET', url: `/api/v1/vouchers/${v.id}`, headers: h('treas') });
    assert.equal(asTreasurer.json().voucher.beneficiaryName, 'Payee One');
    assert.equal(asTreasurer.json().voucher.billPhotoRef, 'photo-ref-1');
    const asCommittee = await app.inject({ method: 'GET', url: `/api/v1/vouchers/${v.id}`, headers: h('comm') });
    assert.equal(asCommittee.statusCode, 200);
    assert.equal(asCommittee.json().voucher.beneficiaryName, null);
    assert.equal(asCommittee.json().voucher.billPhotoRef, null);
    const missing = await app.inject({
      method: 'GET',
      url: '/api/v1/vouchers/00000000-0000-4000-8000-000000000000',
      headers: h('treas'),
    });
    assert.equal(missing.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('V-6: money returned for a rejected paid voucher reverses the ledger entry once and clears the flag', async () => {
  const { app, ledgerStore, generalId, h, key, voucher, decide } = await setup();
  try {
    const v = await voucher(200_000, true);
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, generalId), 4_800_000);
    const rejected = await decide('pres', v.id, 'rejected');
    assert.equal(rejected.json().voucher.status, 'rejected_paid_flagged');

    const notYet = await voucher(100_000);
    const wrongState = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${notYet.id}/money-returned`,
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { businessDate: '2026-12-12' },
    });
    assert.equal(wrongState.statusCode, 409);
    assert.equal(wrongState.json().code, 'VOUCHER_NOT_FLAGGED');

    const returned = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${v.id}/money-returned`,
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { businessDate: '2026-12-12' },
    });
    assert.equal(returned.statusCode, 200, returned.body);
    assert.equal(returned.json().voucher.status, 'rejected');
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, generalId), 5_000_000);

    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${v.id}/money-returned`,
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { businessDate: '2026-12-12' },
    });
    assert.equal(again.statusCode, 409);
    assert.equal(await ledgerStore.getFundBalance(MOSQUE, generalId), 5_000_000, 'never reversed twice');

    const noKey = await app.inject({
      method: 'POST',
      url: `/api/v1/vouchers/${v.id}/money-returned`,
      headers: h('treas'),
      payload: { businessDate: '2026-12-12' },
    });
    assert.equal(noKey.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('C-2: witness signatures are stored as small strokes, validated, and listed in the history', async () => {
  const { app, h, key } = await setup();
  try {
    const base = {
      fundCode: 'general',
      sourceKind: 'jummah',
      recorderName: 'Ali',
      witness1Name: 'Imran',
      witness2Name: 'Bilal',
      denominations: [{ denominationPaise: 50_000, count: 4 }],
      businessDate: '2026-12-11',
    };
    const strokes = [
      [
        [10, 20],
        [400, 500],
        [990, 30],
      ],
    ];
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { ...base, witnessSignatures: { witness1: strokes, witness2: null } },
    });
    assert.equal(ok.statusCode, 201, ok.body);

    const outOfRange = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { ...base, witnessSignatures: { witness1: [[[5000, 1]]] } },
    });
    assert.equal(outOfRange.statusCode, 400);
    assert.equal(outOfRange.json().code, 'INVALID_SIGNATURE');

    const notStrokes = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { ...base, witnessSignatures: { witness1: 'data:image/png;base64,AAAA' } },
    });
    assert.equal(notStrokes.statusCode, 400);

    const none = await app.inject({
      method: 'POST',
      url: '/api/v1/cash-counts',
      headers: h('treas', { 'idempotency-key': key() }),
      payload: { ...base, recorderName: 'Ali2', witness1Name: 'Imran2', witness2Name: 'Bilal2' },
    });
    assert.equal(none.statusCode, 201, 'signatures are optional: a witness with an account needs none');

    const history = await app.inject({ method: 'GET', url: '/api/v1/cash-counts', headers: h('pres') });
    assert.equal(history.statusCode, 200);
    const rows = history.json().cashCounts as Array<{
      witnessSignatures: unknown;
      recorderName: string;
      totalPaise: number;
    }>;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].recorderName, 'Ali2', 'newest first');
    assert.equal(rows[0].witnessSignatures, null);
    assert.deepEqual(rows[1].witnessSignatures, { witness1: strokes, witness2: null });
    assert.equal(rows[1].totalPaise, 200_000);

    const asCommittee = await app.inject({ method: 'GET', url: '/api/v1/cash-counts', headers: h('comm') });
    assert.equal(asCommittee.statusCode, 403, 'names of recorder and witnesses are not for a committee member');
  } finally {
    await app.close();
  }
});
