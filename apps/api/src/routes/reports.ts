import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { LedgerStore } from '../repositories/ledgerRepository.ts';
import type { MemberStore } from '../repositories/memberRepository.ts';
import type { Phase2Store } from '../repositories/phase2Repository.ts';
import type { ReportStore } from '../repositories/reportRepository.ts';
import { ServiceError } from '../services/memberService.ts';
import { computeMonthlyFundTotals, publishMonthlyReport, toPublicReportOutput } from '../services/reportService.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Registers P3-1 monthly report preview, publish, and public snapshot routes (ADR-0003, ADR-0007).
 */
export async function registerReportRoutes(
  app: FastifyInstance,
  reportStore: ReportStore,
  ledgerStore: LedgerStore,
  phase2Store: Phase2Store,
  memberStore: MemberStore,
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
        const mine = await memberStore.listActiveMembershipsForUser(request.verifiedIdentity?.uid ?? '');
        const institutionName =
          mine.find((m) => m.institutionId === auth.membership.institutionId)?.institutionName ?? '';
        const published = await reportStore.listSnapshots(auth.membership.institutionId, request.params.yearMonth);
        return { yearMonth: request.params.yearMonth, institutionName, publishedRevisions: published.length, funds };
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
      // The server looks for waiting vouchers itself (SSOT R-3); the client's word is never enough.
      const institutionId = auth.membership.institutionId;
      const vouchers = await phase2Store.listVouchers(institutionId);
      const waiting = vouchers.some(
        (v) => v.status === 'awaiting_approval' && v.businessDate.slice(0, 7) === request.params.yearMonth,
      );
      // A correction the president has not decided yet could still change the totals.
      if ((await ledgerStore.listCorrectionRequests(institutionId, 'pending')).length > 0) {
        throw new ServiceError('CORRECTIONS_PENDING', 409, 'Decide the waiting corrections before publishing');
      }
      // The public page shows this name, so it comes from the mosque's own record, not from the request.
      const mine = await memberStore.listActiveMembershipsForUser(request.verifiedIdentity?.uid ?? '');
      const recordedName = mine.find((m) => m.institutionId === institutionId)?.institutionName ?? '';
      const snapshot = await publishMonthlyReport(reportStore, ledgerStore, {
        institutionId: auth.membership.institutionId,
        institutionStatus: (await memberStore.findInstitution(institutionId))?.status ?? 'pending',
        institutionName: recordedName || (request.body?.institutionName ?? 'Mosque'),
        actorUserId: auth.membership.appUserId,
        yearMonth: request.params.yearMonth,
        hasAwaitingVouchers: waiting || request.body?.hasAwaitingVouchers === true,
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
      // Any masjid that is not verified right now answers exactly like an unknown one (no leak of which exist).
      const { institutionId, yearMonth } = request.params;
      const institution = UUID_RE.test(institutionId) ? await memberStore.findInstitution(institutionId) : null;
      const snapshots =
        institution?.status === 'verified' ? await reportStore.listSnapshots(institutionId, yearMonth) : [];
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
