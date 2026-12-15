import type { FastifyInstance } from 'fastify';
import type { MemberStore } from '../repositories/memberRepository.ts';

/**
 * Registers the authenticated /api/v1/me routes: the active institution membership, and the caller's own
 * memberships across mosques (so a returning member can choose where to work after sign-in).
 */
export async function registerMeRoutes(app: FastifyInstance, memberStore: MemberStore): Promise<void> {
  app.get('/api/v1/me', { config: { right: 'read_published_reports' } }, async (request) => {
    const auth = request.authContext;
    return {
      institutionId: auth?.membership.institutionId,
      role: auth?.membership.role,
    };
  });

  app.get('/api/v1/me/memberships', { config: { skipInstitutionCheck: true } }, async (request) => {
    const uid = request.verifiedIdentity?.uid ?? '';
    const memberships = await memberStore.listActiveMembershipsForUser(uid);
    return {
      memberships: memberships.map((m) => ({
        institutionId: m.institutionId,
        institutionName: m.institutionName,
        institutionStatus: m.institutionStatus,
        role: m.role,
        canApproveVouchers: m.canApproveVouchers,
      })),
    };
  });
}
