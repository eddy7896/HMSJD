import Fastify, { type FastifyInstance } from 'fastify';
import { registerCors, resolveCorsOrigins } from './plugins/cors.ts';
import { type MembershipLookup, registerAuthGuard } from './plugins/authGuard.ts';
import { type HouseholdStore, InMemoryHouseholdStore } from './repositories/householdRepository.ts';
import { InMemoryLedgerStore, type LedgerStore } from './repositories/ledgerRepository.ts';
import { InMemoryMemberStore, type MemberStore } from './repositories/memberRepository.ts';
import { InMemoryReportStore, type ReportStore } from './repositories/reportRepository.ts';
import { InMemoryPhase2Store, type Phase2Store } from './repositories/phase2Repository.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerHouseholdRoutes } from './routes/households.ts';
import { registerLedgerRoutes } from './routes/ledger.ts';
import { registerMeRoutes } from './routes/me.ts';
import { registerMemberRoutes } from './routes/members.ts';
import { registerReportRoutes } from './routes/reports.ts';
import { registerPhase2Routes } from './routes/phase2.ts';

export interface BuildAppOptions {
  nodeEnv?: string;
  allowTestTokens?: boolean;
  corsAllowedOrigins?: string[];
  memberStore?: MemberStore;
  householdStore?: HouseholdStore;
  ledgerStore?: LedgerStore;
  reportStore?: ReportStore;
  phase2Store?: Phase2Store;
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
  const phase2Store = options.phase2Store ?? new InMemoryPhase2Store();
  const lookupMembership =
    options.lookupMembership ?? ((uid, institutionId) => memberStore.findMembership(uid, institutionId));

  const app = Fastify({
    logger: nodeEnv !== 'test',
  });

  registerCors(app, options.corsAllowedOrigins ?? resolveCorsOrigins(nodeEnv, process.env.CORS_ALLOWED_ORIGINS));

  registerAuthGuard(app, {
    nodeEnv,
    allowTestTokens,
    lookupMembership,
  });

  await registerHealthRoutes(app);
  await registerMeRoutes(app, memberStore);
  await registerMemberRoutes(app, memberStore);
  await registerHouseholdRoutes(app, householdStore);
  await registerLedgerRoutes(app, ledgerStore);
  await registerReportRoutes(app, reportStore, ledgerStore);
  await registerPhase2Routes(app, phase2Store, ledgerStore);

  return app;
}
