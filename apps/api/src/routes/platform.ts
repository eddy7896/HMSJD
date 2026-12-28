import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  decide,
  listAwaitingDecision,
  type PlatformDeps,
  parseDecision,
  readDocumentAnyMasjid,
} from '../services/platformService.ts';
import { ServiceError } from '../services/serviceError.ts';
import type { BlobStore } from '../storage/blobStore.ts';

/**
 * Platform owner routes (verification decisions). The auth guard lets a request through only when the
 * verified phone is a platform owner phone and the route is in its PLATFORM_ROUTES list; every masjid
 * member gets 403. These are the only routes that can change a masjid's status.
 */
export async function registerPlatformRoutes(
  app: FastifyInstance,
  deps: PlatformDeps & { blobs: BlobStore },
): Promise<void> {
  const fail = (error: unknown, requestId: string, reply: FastifyReply) => {
    if (error instanceof ServiceError) {
      return reply.code(error.statusCode).send(createErrorEnvelope(error.code, requestId));
    }
    throw error;
  };

  app.get<{ Querystring: { status?: string } }>(
    '/api/v1/platform/verifications',
    { config: { platformOwner: true } },
    async (request, reply) => {
      const status = request.query.status ?? 'pending';
      if (status !== 'pending') {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }
      return { items: await listAwaitingDecision(deps) };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/platform/documents/:id',
    { config: { platformOwner: true } },
    async (request, reply) => {
      try {
        const blob = await readDocumentAnyMasjid(deps, request.params.id);
        return reply
          .header('content-type', blob.contentType)
          .header('content-disposition', 'attachment')
          .header('cache-control', 'private, no-store')
          .header('x-content-type-options', 'nosniff')
          .send(blob.bytes);
      } catch (error) {
        return fail(error, request.id, reply);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/platform/institutions/:id/decision',
    { config: { platformOwner: true } },
    async (request, reply) => {
      const identity = request.verifiedIdentity;
      if (!identity?.phoneNumber) return reply.code(403).send(createErrorEnvelope('FORBIDDEN', request.id));
      try {
        const { decision, reason } = parseDecision(request.body);
        return await decide(deps, {
          institutionId: request.params.id,
          decision,
          reason,
          actorUid: identity.uid,
          actorPhone: identity.phoneNumber,
        });
      } catch (error) {
        return fail(error, request.id, reply);
      }
    },
  );
}
