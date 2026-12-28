import type { Pool } from 'pg';
import { PgBillPhotoStore } from './pgBillPhotoStore.ts';
import { PgHouseholdStore } from './pgHouseholdStore.ts';
import { PgLedgerStore } from './pgLedgerStore.ts';
import { PgMemberStore } from './pgMemberStore.ts';
import { PgPhase2Store } from './pgPhase2Store.ts';
import { PgReportStore } from './pgReportStore.ts';
import { PgSettingsStore } from './pgSettingsStore.ts';
import { PgVerificationStore } from './pgVerificationStore.ts';
import { PgUnitOfWork } from './pgUnitOfWork.ts';

/** All stores on one pool. Pass the result to buildApp to run the API on PostgreSQL. */
export function createPgStores(pool: Pool) {
  return {
    memberStore: new PgMemberStore(pool),
    householdStore: new PgHouseholdStore(pool),
    ledgerStore: new PgLedgerStore(pool),
    reportStore: new PgReportStore(pool),
    phase2Store: new PgPhase2Store(pool),
    settingsStore: new PgSettingsStore(pool),
    billPhotoStore: new PgBillPhotoStore(pool),
    verificationStore: new PgVerificationStore(pool),
    unitOfWork: new PgUnitOfWork(pool),
  };
}
