import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

test('E-TEN / E-AUD: 0001_init.sql enforces forced RLS and append-only audit_event', () => {
  const sql = readFileSync(resolve('migrations/0001_init.sql'), 'utf8');

  assert.match(sql, /CREATE ROLE hmsjd_api NOLOGIN NOSUPERUSER/);
  assert.match(sql, /ALTER TABLE membership ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /ALTER TABLE membership FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /ALTER TABLE audit_event FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /BEFORE UPDATE OR DELETE ON audit_event/);
  assert.match(sql, /REVOKE UPDATE, DELETE ON audit_event FROM hmsjd_api/);

  const invitesSql = readFileSync(resolve('migrations/0002_invites.sql'), 'utf8');
  assert.match(invitesSql, /ALTER TABLE member_invite ENABLE ROW LEVEL SECURITY/);
  assert.match(invitesSql, /ALTER TABLE member_invite FORCE ROW LEVEL SECURITY/);

  const householdsSql = readFileSync(resolve('migrations/0003_households.sql'), 'utf8');
  assert.match(householdsSql, /ALTER TABLE household ENABLE ROW LEVEL SECURITY/);
  assert.match(householdsSql, /ALTER TABLE household FORCE ROW LEVEL SECURITY/);

  const ledgerSql = readFileSync(resolve('migrations/0004_funds_ledger.sql'), 'utf8');
  assert.match(ledgerSql, /ALTER TABLE fund ENABLE ROW LEVEL SECURITY/);
  assert.match(ledgerSql, /ALTER TABLE ledger_entry FORCE ROW LEVEL SECURITY/);
  assert.match(ledgerSql, /BEFORE UPDATE OR DELETE ON ledger_entry/);
  assert.match(ledgerSql, /REVOKE UPDATE, DELETE ON ledger_entry FROM hmsjd_api/);

  const repSql = readFileSync(resolve('migrations/0006_published_reports.sql'), 'utf8');
  assert.match(repSql, /ALTER TABLE published_report FORCE ROW LEVEL SECURITY/);
  assert.match(repSql, /BEFORE UPDATE OR DELETE ON published_report/);
  assert.match(repSql, /GRANT SELECT ON published_report TO hmsjd_public/);
  const p2Sql = readFileSync(resolve('migrations/0005_cash_vouchers_transfers.sql'), 'utf8');
  assert.match(p2Sql, /ALTER TABLE cash_count FORCE ROW LEVEL SECURITY/);
  assert.match(p2Sql, /ALTER TABLE voucher FORCE ROW LEVEL SECURITY/);
  assert.match(p2Sql, /ALTER TABLE fund_transfer FORCE ROW LEVEL SECURITY/);
});
