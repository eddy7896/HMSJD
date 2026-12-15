import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { FundCode, LedgerEntryKind, LedgerStore } from '../repositories/ledgerRepository.ts';
import {
  decideCorrection,
  listCorrectionRequests,
  listFundBalances,
  listLedgerForRole,
  proposeOpeningBalance,
  recordLedgerEntry,
  requestOrReverseLedgerEntry,
} from '../services/ledgerService.ts';
import { ServiceError } from '../services/memberService.ts';

interface OpeningBalanceBody {
  openingBalancePaise?: unknown;
}

interface RecordEntryBody {
  fundCode?: FundCode;
  entryKind?: Extract<LedgerEntryKind, 'chanda' | 'cash_count' | 'voucher'>;
  amountPaise?: unknown;
  businessDate?: string;
  householdId?: string | null;
  beneficiaryName?: string | null;
  reason?: string | null;
  clientEventId?: string | null;
  recordedAtClient?: string | null;
}

interface ReverseBody {
  reason?: string;
  businessDate?: string;
}

function getIdempotencyKey(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string') return null;
  const trimmed = header.trim();
  return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
}

/**
 * Registers P1-3a funds, opening balances, ledger, and reversal routes (ADR-0005, ADR-0006, ADR-0007).
 */
export async function registerLedgerRoutes(app: FastifyInstance, store: LedgerStore): Promise<void> {
  app.get('/api/v1/funds', { config: { right: 'see_ledger' } }, async (request) => {
    const institutionId = request.authContext?.membership.institutionId ?? '';
    const funds = await listFundBalances(store, institutionId);
    return { funds };
  });

  app.post<{ Params: { code: FundCode }; Body: OpeningBalanceBody }>(
    '/api/v1/funds/:code/opening-balance',
    { config: { right: 'record_money_create_vouchers' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      try {
        const proposal = await proposeOpeningBalance(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          fundCode: request.params.code,
          openingBalancePaise: request.body?.openingBalancePaise,
        });
        // Not applied yet: the president approves it (SSOT F-10).
        return reply.code(202).send({ request: proposal });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.get<{ Querystring: { fundCode?: FundCode } }>(
    '/api/v1/ledger',
    { config: { right: 'see_ledger' } },
    async (request) => {
      const auth = request.authContext;
      const entries = await listLedgerForRole(store, {
        institutionId: auth?.membership.institutionId ?? '',
        role: auth?.membership.role ?? 'public',
        fundCode: request.query.fundCode,
      });
      return { entries };
    },
  );

  app.post<{ Body: RecordEntryBody }>(
    '/api/v1/ledger/entries',
    { config: { right: 'record_money_create_vouchers' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      const idempotencyKey = getIdempotencyKey(request.headers['idempotency-key']);
      if (!idempotencyKey) {
        return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));
      }

      const body = request.body ?? {};
      if (!body.fundCode || !body.entryKind || !body.businessDate) {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }

      try {
        const result = await recordLedgerEntry(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          idempotencyKey,
          fundCode: body.fundCode,
          entryKind: body.entryKind,
          amountPaise: body.amountPaise,
          businessDate: body.businessDate,
          householdId: body.householdId,
          beneficiaryName: body.beneficiaryName,
          reason: body.reason,
          clientEventId: body.clientEventId,
          recordedAtClient: body.recordedAtClient,
        });
        return reply.code(result.statusCode).send({ entry: result.entry });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { id: string }; Body: ReverseBody }>(
    '/api/v1/ledger/entries/:id/reverse',
    { config: { right: 'record_money_create_vouchers' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      const idempotencyKey = getIdempotencyKey(request.headers['idempotency-key']);
      if (!idempotencyKey) {
        return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));
      }

      const body = request.body ?? {};
      try {
        const result = await requestOrReverseLedgerEntry(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          idempotencyKey,
          targetEntryId: request.params.id,
          reason: body.reason ?? '',
          businessDate: body.businessDate ?? '',
        });
        return reply
          .code(result.statusCode)
          .send(result.kind === 'request' ? { request: result.request } : { entry: result.entry });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.get<{ Querystring: { status?: string } }>(
    '/api/v1/ledger/corrections',
    { config: { right: 'see_ledger' } },
    async (request, reply) => {
      const status = request.query.status;
      if (status !== undefined && status !== 'pending' && status !== 'approved' && status !== 'rejected') {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }
      const corrections = await listCorrectionRequests(
        store,
        request.authContext?.membership.institutionId ?? '',
        status,
      );
      return { corrections };
    },
  );

  app.post<{ Params: { id: string }; Body: { decision?: unknown; reason?: unknown } }>(
    '/api/v1/ledger/corrections/:id/decision',
    { config: { right: 'approve_corrections' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      try {
        const correction = await decideCorrection(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          requestId: request.params.id,
          decision: request.body?.decision,
          reason: request.body?.reason,
        });
        return { correction };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );
}
