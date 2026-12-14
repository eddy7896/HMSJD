import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { FundCode, LedgerStore } from '../repositories/ledgerRepository.ts';
import type { Phase2Store } from '../repositories/phase2Repository.ts';
import type { SettingsStore } from '../repositories/settingsRepository.ts';
import { ServiceError } from '../services/memberService.ts';
import {
  createFundTransfer,
  createVoucher,
  decideFundTransfer,
  decideVoucher,
  getVoucherDetail,
  listCashCountsForInstitution,
  listTransfersForInstitution,
  listVouchersForRole,
  recordCashCount,
  recordVoucherMoneyReturned,
  reviseVoucher,
} from '../services/phase2Service.ts';

function getIdempotencyKey(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string') return null;
  const trimmed = header.trim();
  return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
}

/**
 * Registers P2-1, P2-2, and P2-5 routes (cash counts, vouchers, approvals, fund transfers).
 */
export async function registerPhase2Routes(
  app: FastifyInstance,
  phase2Store: Phase2Store,
  ledgerStore: LedgerStore,
  settingsStore: SettingsStore,
): Promise<void> {
  app.post<{
    Body: {
      fundCode?: FundCode;
      sourceKind?: 'jummah' | 'golak';
      recorderName?: string;
      witness1Name?: string;
      witness2Name?: string;
      denominations?: Array<{ denominationPaise: unknown; count: unknown }>;
      businessDate?: string;
      witnessSignatures?: unknown;
    };
  }>('/api/v1/cash-counts', { config: { right: 'record_money_create_vouchers' } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    const idempotencyKey = getIdempotencyKey(request.headers['idempotency-key']);
    if (!idempotencyKey) return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));

    const body = request.body ?? {};
    try {
      const cashCount = await recordCashCount(phase2Store, ledgerStore, {
        institutionId: auth.membership.institutionId,
        actorUserId: auth.membership.appUserId,
        idempotencyKey,
        fundCode: body.fundCode ?? 'general',
        sourceKind: body.sourceKind ?? 'jummah',
        recorderName: body.recorderName ?? '',
        witness1Name: body.witness1Name ?? '',
        witness2Name: body.witness2Name ?? '',
        denominations: body.denominations ?? [],
        businessDate: body.businessDate ?? '',
        witnessSignatures: body.witnessSignatures,
      });
      return reply.code(201).send({ cashCount });
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
      }
      throw error;
    }
  });

  app.get('/api/v1/vouchers', { config: { right: 'see_ledger' } }, async (request) => {
    const auth = request.authContext;
    const vouchers = await listVouchersForRole(phase2Store, {
      institutionId: auth?.membership.institutionId ?? '',
      role: auth?.membership.role ?? 'public',
    });
    return { vouchers };
  });

  app.post<{
    Body: {
      fundCode?: FundCode;
      amountPaise?: unknown;
      purpose?: string;
      isWelfare?: boolean;
      beneficiaryName?: string | null;
      billPhotoRef?: string;
      paid?: boolean;
      businessDate?: string;
    };
  }>('/api/v1/vouchers', { config: { right: 'record_money_create_vouchers' } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    const idempotencyKey = getIdempotencyKey(request.headers['idempotency-key']);
    if (!idempotencyKey) return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));

    const body = request.body ?? {};
    try {
      const voucher = await createVoucher(phase2Store, ledgerStore, {
        institutionId: auth.membership.institutionId,
        actorUserId: auth.membership.appUserId,
        idempotencyKey,
        fundCode: body.fundCode ?? 'general',
        amountPaise: body.amountPaise,
        purpose: body.purpose ?? '',
        isWelfare: body.isWelfare,
        beneficiaryName: body.beneficiaryName,
        billPhotoRef: body.billPhotoRef ?? '',
        paid: body.paid,
        businessDate: body.businessDate ?? '',
        thresholdPaise: (await settingsStore.get(auth.membership.institutionId)).voucherThresholdPaise,
      });
      return reply.code(201).send({ voucher });
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
      }
      throw error;
    }
  });

  app.get('/api/v1/cash-counts', { config: { right: 'read_beneficiary_names' } }, async (request) => {
    const cashCounts = await listCashCountsForInstitution(phase2Store, {
      institutionId: request.authContext?.membership.institutionId ?? '',
    });
    return { cashCounts };
  });

  app.get<{ Params: { id: string } }>(
    '/api/v1/vouchers/:id',
    { config: { right: 'see_ledger' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      try {
        return await getVoucherDetail(phase2Store, {
          institutionId: auth.membership.institutionId,
          voucherId: request.params.id,
          role: auth.membership.role,
        });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.patch<{
    Params: { id: string };
    Body: {
      fundCode?: FundCode;
      amountPaise?: unknown;
      purpose?: string;
      isWelfare?: boolean;
      beneficiaryName?: string | null;
      billPhotoRef?: string;
      businessDate?: string;
    };
  }>('/api/v1/vouchers/:id', { config: { right: 'record_money_create_vouchers' } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    try {
      const voucher = await reviseVoucher(phase2Store, {
        institutionId: auth.membership.institutionId,
        actorUserId: auth.membership.appUserId,
        voucherId: request.params.id,
        thresholdPaise: (await settingsStore.get(auth.membership.institutionId)).voucherThresholdPaise,
        changes: request.body ?? {},
      });
      return { voucher };
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
      }
      throw error;
    }
  });

  app.post<{ Params: { id: string }; Body: { businessDate?: string } }>(
    '/api/v1/vouchers/:id/money-returned',
    { config: { right: 'record_money_create_vouchers' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      const idempotencyKey = getIdempotencyKey(request.headers['idempotency-key']);
      if (!idempotencyKey) return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));
      try {
        const voucher = await recordVoucherMoneyReturned(phase2Store, ledgerStore, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          voucherId: request.params.id,
          idempotencyKey,
          businessDate: request.body?.businessDate ?? '',
        });
        return { voucher };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { id: string }; Body: { decision?: 'approved' | 'rejected'; reason?: string } }>(
    '/api/v1/vouchers/:id/decide',
    { config: { right: 'approve_vouchers' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      const decision = request.body?.decision;
      if (decision !== 'approved' && decision !== 'rejected') {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }

      try {
        const voucher = await decideVoucher(phase2Store, ledgerStore, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          voucherId: request.params.id,
          decision,
          reason: request.body?.reason,
        });
        return { voucher };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.get('/api/v1/transfers', { config: { right: 'see_ledger' } }, async (request) => {
    const transfers = await listTransfersForInstitution(phase2Store, {
      institutionId: request.authContext?.membership.institutionId ?? '',
    });
    return { transfers };
  });

  app.post<{
    Body: {
      fromFundCode?: FundCode;
      toFundCode?: FundCode;
      amountPaise?: unknown;
      reason?: string;
      businessDate?: string;
    };
  }>('/api/v1/transfers', { config: { right: 'record_money_create_vouchers' } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    const body = request.body ?? {};
    if (!body.fromFundCode || !body.toFundCode || !body.businessDate) {
      return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
    }

    try {
      const transfer = await createFundTransfer(phase2Store, ledgerStore, {
        institutionId: auth.membership.institutionId,
        actorUserId: auth.membership.appUserId,
        fromFundCode: body.fromFundCode,
        toFundCode: body.toFundCode,
        amountPaise: body.amountPaise,
        reason: body.reason ?? '',
        businessDate: body.businessDate,
      });
      return reply.code(201).send({ transfer });
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
      }
      throw error;
    }
  });

  app.post<{ Params: { id: string }; Body: { decision?: 'approved' | 'rejected' } }>(
    '/api/v1/transfers/:id/decide',
    { config: { right: 'approve_vouchers' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      const decision = request.body?.decision;
      if (decision !== 'approved' && decision !== 'rejected') {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }

      try {
        const transfer = await decideFundTransfer(phase2Store, ledgerStore, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          transferId: request.params.id,
          decision,
        });
        return { transfer };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );
}
