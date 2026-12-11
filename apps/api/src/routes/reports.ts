import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { LedgerStore } from '../repositories/ledgerRepository.ts';
import type { ReportStore } from '../repositories/reportRepository.ts';
import { ServiceError } from '../services/memberService.ts';
import { computeMonthlyFundTotals, publishMonthlyReport, toPublicReportOutput } from '../services/reportService.ts';

/**
 * Registers P3-1 monthly report preview, publish, and public snapshot routes (ADR-0003, ADR-0007).
 */
export async function registerReportRoutes(
  app: FastifyInstance,
  reportStore: ReportStore,
  ledgerStore: LedgerStore,
): Promise<void> {
  app.get<{ Params: { yearMonth: string } }>(
    '/api/v1/reports/:yearMonth/preview',
    { config: { right: 'see_ledger' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      try {
        const funds = await computeMonthlyFundTotals(
          ledgerStore,
          auth.membership.institutionId,
          request.params.yearMonth,
        );
        return { yearMonth: request.params.yearMonth, funds };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.post<{
    Params: { yearMonth: string };
    Body: { institutionName?: string; hasAwaitingVouchers?: boolean };
  }>('/api/v1/reports/:yearMonth/publish', { config: { right: 'approve_publish_reports' } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    try {
      const snapshot = await publishMonthlyReport(reportStore, ledgerStore, {
        institutionId: auth.membership.institutionId,
        institutionName: request.body?.institutionName ?? 'Mosque',
        actorUserId: auth.membership.appUserId,
        yearMonth: request.params.yearMonth,
        hasAwaitingVouchers: request.body?.hasAwaitingVouchers,
      });
      return reply.code(201).send({ report: toPublicReportOutput(snapshot) });
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
      }
      throw error;
    }
  });

  app.get<{ Params: { institutionId: string; yearMonth: string } }>(
    '/api/v1/public/reports/:institutionId/:yearMonth',
    { config: { public: true } },
    async (request, reply) => {
      const snapshots = await reportStore.listSnapshots(request.params.institutionId, request.params.yearMonth);
      if (snapshots.length === 0) {
        return reply.code(404).send(createErrorEnvelope('REPORT_NOT_FOUND', request.id));
      }
      const latest = snapshots[snapshots.length - 1];
      return {
        report: toPublicReportOutput(latest),
        revisionsCount: snapshots.length,
      };
    },
  );
}
