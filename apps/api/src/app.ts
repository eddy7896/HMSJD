import Fastify, { type FastifyInstance } from 'fastify';
import { type MembershipLookup, registerAuthGuard } from './plugins/authGuard.ts';
import { type HouseholdStore, InMemoryHouseholdStore } from './repositories/householdRepository.ts';
import { InMemoryLedgerStore, type LedgerStore } from './repositories/ledgerRepository.ts';
import { InMemoryMemberStore, type MemberStore } from './repositories/memberRepository.ts';
import { InMemoryReportStore, type ReportStore } from './repositories/reportRepository.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerHouseholdRoutes } from './routes/households.ts';
import { registerLedgerRoutes } from './routes/ledger.ts';
import { registerMeRoutes } from './routes/me.ts';
import { registerMemberRoutes } from './routes/members.ts';
import { registerReportRoutes } from './routes/reports.ts';

export interface BuildAppOptions {
  nodeEnv?: string;
  allowTestTokens?: boolean;
  memberStore?: MemberStore;
  householdStore?: HouseholdStore;
  ledgerStore?: LedgerStore;
  reportStore?: ReportStore;
  lookupMembership?: MembershipLookup;
}

/**
 * Builds the Fastify application instance with central auth, tenancy, and route registration.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const allowTestTokens =
    options.allowTestTokens ?? (nodeEnv !== 'production' && process.env.ALLOW_TEST_TOKENS === 'true');
  const memberStore = options.memberStore ?? new InMemoryMemberStore();
  const householdStore = options.householdStore ?? new InMemoryHouseholdStore();
  const ledgerStore = options.ledgerStore ?? new InMemoryLedgerStore();
  const reportStore = options.reportStore ?? new InMemoryReportStore();
  const lookupMembership =
    options.lookupMembership ?? ((uid, institutionId) => memberStore.findMembership(uid, institutionId));

  const app = Fastify({
    logger: nodeEnv !== 'test',
  });

  registerAuthGuard(app, {
    nodeEnv,
    allowTestTokens,
    lookupMembership,
  });

  await registerHealthRoutes(app);
  await registerMeRoutes(app);
  await registerMemberRoutes(app, memberStore);
  await registerHouseholdRoutes(app, householdStore);
  await registerLedgerRoutes(app, ledgerStore);
  await registerReportRoutes(app, reportStore, ledgerStore);

  return app;
}
