import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { MemberStore, StaffRole } from '../repositories/memberRepository.ts';
import { registerMasjid } from '../services/registrationService.ts';
import {
  cancelInvite,
  claimInvitesOnSignIn,
  inviteMember,
  revokeMember,
  ServiceError,
  updateInvite,
} from '../services/memberService.ts';

interface InviteBody {
  phoneE164?: string;
  role?: StaffRole;
  canApproveVouchers?: boolean;
}

/**
 * Registers P1-1 sign-in invite claim and member management routes (ADR-0002, ADR-0003, ADR-0019).
 */
export async function registerMemberRoutes(app: FastifyInstance, store: MemberStore): Promise<void> {
  app.post('/api/v1/auth/claim-invites', { config: { skipInstitutionCheck: true } }, async (request, reply) => {
    const identity = request.verifiedIdentity;
    if (!identity?.phoneNumber) {
      return reply.code(400).send(createErrorEnvelope('PHONE_CLAIM_REQUIRED', request.id));
    }
    try {
      const memberships = await claimInvitesOnSignIn(store, {
        firebaseUid: identity.uid,
        phoneE164: identity.phoneNumber,
      });
      return { memberships };
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
      }
      throw error;
    }
  });

  app.post<{ Body: { name?: unknown; town?: unknown } }>(
    '/api/v1/institutions',
    { config: { skipInstitutionCheck: true } },
    async (request, reply) => {
      const identity = request.verifiedIdentity;
      if (!identity?.phoneNumber) {
        return reply.code(400).send(createErrorEnvelope('PHONE_CLAIM_REQUIRED', request.id));
      }
      const body = request.body ?? {};
      try {
        const { institution, membership } = await registerMasjid(store, {
          name: typeof body.name === 'string' ? body.name : '',
          town: typeof body.town === 'string' ? body.town : '',
          firebaseUid: identity.uid,
          phoneE164: identity.phoneNumber,
        });
        return reply.code(201).send({
          institution: { id: institution.id, name: institution.name, status: institution.status },
          membership,
        });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.get('/api/v1/members', { config: { right: 'manage_members' } }, async (request) => {
    const institutionId = request.authContext?.membership.institutionId ?? '';
    const [memberships, invites] = await Promise.all([
      store.listMemberships(institutionId),
      store.listInvites(institutionId),
    ]);
    return { memberships, invites };
  });

  app.post<{ Body: InviteBody }>(
    '/api/v1/members/invites',
    { config: { right: 'manage_members' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      const body = request.body ?? {};
      if (typeof body.phoneE164 !== 'string' || typeof body.role !== 'string') {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }

      try {
        const invite = await inviteMember(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          phoneE164: body.phoneE164,
          role: body.role as StaffRole,
          canApproveVouchers: body.canApproveVouchers,
        });
        return reply.code(201).send({ invite });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.patch<{ Params: { id: string }; Body: InviteBody }>(
    '/api/v1/members/invites/:id',
    { config: { right: 'manage_members' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      const body = request.body ?? {};
      if (
        (body.role !== undefined && typeof body.role !== 'string') ||
        (body.canApproveVouchers !== undefined && typeof body.canApproveVouchers !== 'boolean')
      ) {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }
      try {
        const invite = await updateInvite(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          inviteId: request.params.id,
          role: body.role,
          canApproveVouchers: body.canApproveVouchers,
        });
        return { invite };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/members/invites/:id',
    { config: { right: 'manage_members' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      try {
        await cancelInvite(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          inviteId: request.params.id,
        });
        return { cancelled: true };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { appUserId: string } }>(
    '/api/v1/members/:appUserId/revoke',
    { config: { right: 'manage_members' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      try {
        await revokeMember(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          targetAppUserId: request.params.appUserId,
        });
        return { revoked: true };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );
}
