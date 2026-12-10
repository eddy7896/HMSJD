import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { HouseholdStore } from '../repositories/householdRepository.ts';
import { createHousehold, deactivateHousehold, updateHousehold } from '../services/householdService.ts';
import { ServiceError } from '../services/memberService.ts';

interface HouseholdCreateBody {
  headName?: string;
  lane?: string;
  houseOrLandmark?: string;
  phoneE164?: string | null;
  pledgePaise?: number | null;
  welfareFlag?: boolean;
}

interface HouseholdUpdateBody extends HouseholdCreateBody {
  expectedVersion?: number;
}

/**
 * Registers P1-2a household routes (SSOT H-1..H-3, ADR-0003).
 */
export async function registerHouseholdRoutes(app: FastifyInstance, store: HouseholdStore): Promise<void> {
  app.get<{ Querystring: { lane?: string } }>(
    '/api/v1/households',
    { config: { right: 'manage_households', readOnly: true } },
    async (request) => {
      const institutionId = request.authContext?.membership.institutionId ?? '';
      const lane = typeof request.query.lane === 'string' ? request.query.lane : undefined;
      const households = await store.listByInstitution(institutionId, lane);
      return { households };
    },
  );

  app.post<{ Body: HouseholdCreateBody }>(
    '/api/v1/households',
    { config: { right: 'manage_households' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      const body = request.body ?? {};
      try {
        const household = await createHousehold(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          headName: body.headName ?? '',
          lane: body.lane ?? '',
          houseOrLandmark: body.houseOrLandmark ?? '',
          phoneE164: body.phoneE164,
          pledgePaise: body.pledgePaise,
          welfareFlag: body.welfareFlag,
        });
        return reply.code(201).send({ household });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.patch<{ Params: { id: string }; Body: HouseholdUpdateBody }>(
    '/api/v1/households/:id',
    { config: { right: 'manage_households' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      const body = request.body ?? {};
      try {
        const household = await updateHousehold(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          householdId: request.params.id,
          expectedVersion: body.expectedVersion ?? 0,
          headName: body.headName,
          lane: body.lane,
          houseOrLandmark: body.houseOrLandmark,
          phoneE164: body.phoneE164,
          pledgePaise: body.pledgePaise,
          welfareFlag: body.welfareFlag,
        });
        return { household };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { id: string }; Body: { expectedVersion?: number } }>(
    '/api/v1/households/:id/deactivate',
    { config: { right: 'manage_households' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) {
        return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      }
      try {
        const household = await deactivateHousehold(store, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          householdId: request.params.id,
          expectedVersion: request.body?.expectedVersion ?? 0,
        });
        return { household };
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );
}
