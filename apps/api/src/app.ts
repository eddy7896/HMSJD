import Fastify, { type FastifyInstance } from 'fastify';
import { registerCors, resolveCorsOrigins } from './plugins/cors.ts';
import { type MembershipLookup, registerAuthGuard } from './plugins/authGuard.ts';
import { assertPlatformOwnerConfig, normalizeOwnerPhones } from './plugins/platformOwner.ts';
import type { TokenVerifier } from './auth/verifyToken.ts';
import { type HouseholdStore, InMemoryHouseholdStore } from './repositories/householdRepository.ts';
import { type BillPhotoStore, InMemoryBillPhotoStore } from './repositories/billPhotoRepository.ts';
import { InMemoryLedgerStore, type LedgerStore } from './repositories/ledgerRepository.ts';
import { InMemoryMemberStore, type MemberStore } from './repositories/memberRepository.ts';
import { InMemoryReportStore, type ReportStore } from './repositories/reportRepository.ts';
import { InMemoryPhase2Store, type Phase2Store } from './repositories/phase2Repository.ts';
import { InMemorySettingsStore, type SettingsStore } from './repositories/settingsRepository.ts';
import { type VerificationStore, InMemoryVerificationStore } from './repositories/verificationRepository.ts';
import { registerVerificationRoutes } from './routes/verification.ts';
import { registerPlatformRoutes } from './routes/platform.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerBillPhotoRoutes } from './routes/billPhotos.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerHouseholdRoutes } from './routes/households.ts';
import { registerLedgerRoutes } from './routes/ledger.ts';
import { registerMeRoutes } from './routes/me.ts';
import { RollbackWith } from './db/tenantTx.ts';
import { type UnitOfWork, passThroughUnitOfWork } from './repositories/unitOfWork.ts';
import { registerMemberRoutes } from './routes/members.ts';
import { registerReportRoutes } from './routes/reports.ts';
import { registerPhase2Routes } from './routes/phase2.ts';
import { DEFAULT_BILL_PHOTO_MAX_BYTES } from './services/billPhotoService.ts';
import { type BlobStore, InMemoryBlobStore, LocalDiskBlobStore } from './storage/blobStore.ts';

export interface BuildAppOptions {
  nodeEnv?: string;
  allowTestTokens?: boolean;
  corsAllowedOrigins?: string[];
  memberStore?: MemberStore;
  householdStore?: HouseholdStore;
  ledgerStore?: LedgerStore;
  reportStore?: ReportStore;
  phase2Store?: Phase2Store;
  settingsStore?: SettingsStore;
  billPhotoStore?: BillPhotoStore;
  verificationStore?: VerificationStore;
  blobStore?: BlobStore;
  billPhotoMaxBytes?: number;
  lookupMembership?: MembershipLookup;
  /** Wraps each writing request in one transaction. Defaults to a pass-through (in-memory stores). */
  unitOfWork?: UnitOfWork;
  /**
   * Verified phone numbers (E.164) of the platform owner, who verifies or rejects masjids. Empty or
   * missing means nobody can reach the platform routes. Read from PLATFORM_OWNER_PHONES in server.ts.
   */
  platformOwnerPhones?: string[];
  /** Verifies real (non-test) bearer tokens, e.g. Firebase ID tokens. */
  tokenVerifier?: TokenVerifier;
}

/**
 * Builds the Fastify application instance with central auth, tenancy, and route registration.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const allowTestTokens =
    options.allowTestTokens ?? (nodeEnv !== 'production' && process.env.ALLOW_TEST_TOKENS === 'true');
  // Stop at start-up on a bad owner list, or on owner phones with test tokens on (anyone could claim one).
  const platformOwnerPhones = normalizeOwnerPhones(options.platformOwnerPhones ?? []);
  assertPlatformOwnerConfig(platformOwnerPhones, allowTestTokens);
  const memberStore = options.memberStore ?? new InMemoryMemberStore();
  const householdStore = options.householdStore ?? new InMemoryHouseholdStore();
  const ledgerStore = options.ledgerStore ?? new InMemoryLedgerStore();
  const reportStore = options.reportStore ?? new InMemoryReportStore();
  const phase2Store = options.phase2Store ?? new InMemoryPhase2Store();
  const settingsStore = options.settingsStore ?? new InMemorySettingsStore();
  const billPhotoStore = options.billPhotoStore ?? new InMemoryBillPhotoStore();
  const verificationStore = options.verificationStore ?? new InMemoryVerificationStore();
  // Development only: BILL_PHOTO_DIR keeps photos on local disk; the real private store is chosen in P4-1.
  const blobStore =
    options.blobStore ??
    (process.env.BILL_PHOTO_DIR && nodeEnv !== 'production'
      ? new LocalDiskBlobStore(process.env.BILL_PHOTO_DIR)
      : new InMemoryBlobStore());
  const lookupMembership =
    options.lookupMembership ?? ((uid, institutionId) => memberStore.findMembership(uid, institutionId));

  const app = Fastify({
    logger: nodeEnv !== 'test',
  });

  // Every request that changes data runs as one unit: if anything in it fails, or it answers with
  // an error status, none of its writes are kept (E-SYNC). Must be added before routes are registered.
  const unitOfWork = options.unitOfWork ?? passThroughUnitOfWork;
  const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const handler = route.handler;
    if (!handler || !methods.some((m) => WRITE_METHODS.has(m))) return;
    route.handler = async function wrapped(this: FastifyInstance, request, reply) {
      const institutionId = request.authContext?.membership.institutionId;
      if (!institutionId) return handler.call(this, request, reply);
      return unitOfWork.run(institutionId, async () => {
        const result = await handler.call(this, request, reply);
        if (reply.statusCode >= 400) throw new RollbackWith(result);
        return result;
      });
    };
  });

  registerCors(app, options.corsAllowedOrigins ?? resolveCorsOrigins(nodeEnv, process.env.CORS_ALLOWED_ORIGINS));

  registerAuthGuard(app, {
    nodeEnv,
    allowTestTokens,
    lookupMembership,
    platformOwnerPhones,
    verifier: options.tokenVerifier,
  });

  await registerHealthRoutes(app);
  await registerMeRoutes(app, memberStore);
  await registerMemberRoutes(app, memberStore);
  await registerHouseholdRoutes(app, householdStore);
  await registerLedgerRoutes(app, ledgerStore);
  await registerReportRoutes(app, reportStore, ledgerStore, phase2Store, memberStore);
  await registerSettingsRoutes(app, settingsStore);
  await registerPhase2Routes(app, phase2Store, ledgerStore, settingsStore);
  await registerBillPhotoRoutes(app, {
    photos: billPhotoStore,
    blobs: blobStore,
    phase2Store,
    maxBytes: options.billPhotoMaxBytes ?? DEFAULT_BILL_PHOTO_MAX_BYTES,
  });
  await registerVerificationRoutes(app, {
    verification: verificationStore,
    blobs: blobStore,
    phase2Store,
    memberStore,
    maxBytes: options.billPhotoMaxBytes ?? DEFAULT_BILL_PHOTO_MAX_BYTES,
  });
  await registerPlatformRoutes(app, {
    memberStore,
    verificationStore,
    unitOfWork,
    blobs: blobStore,
  });

  return app;
}
