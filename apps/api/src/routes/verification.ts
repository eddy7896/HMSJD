import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import { ServiceError } from '../services/memberService.ts';
import {
  getVerification,
  parseKind,
  readDocument,
  submitVerification,
  uploadDocument,
  type VerificationDeps,
} from '../services/verificationService.ts';

/**
 * Masjid verification documents. President only (`manage_members`); documents are personal data, so they are
 * never part of any public output or the memberships list. Nothing here can change a masjid's status.
 */
export async function registerVerificationRoutes(app: FastifyInstance, deps: VerificationDeps): Promise<void> {
  // Encapsulated so the raw-body parsers and the too-large answer apply to these routes only.
  await app.register(async (scope) => {
    registerInScope(scope, deps);
  });
}

function registerInScope(app: FastifyInstance, deps: VerificationDeps): void {
  app.setErrorHandler((error, request, reply) => {
    if ((error as { code?: string }).code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.code(413).send(createErrorEnvelope('FILE_TOO_LARGE', request.id));
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status === 415) return reply.code(415).send(createErrorEnvelope('UNSUPPORTED_MEDIA_TYPE', request.id));
    return reply
      .code(status)
      .send(createErrorEnvelope(status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED', request.id));
  });

  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) {
    app.addContentTypeParser(type, { parseAs: 'buffer', bodyLimit: deps.maxBytes + 1024 }, (_req, body, done) =>
      done(null, body),
    );
  }

  const fail = (
    error: unknown,
    requestId: string,
    reply: { code: (n: number) => { send: (b: unknown) => unknown } },
  ) => {
    if (error instanceof ServiceError)
      return reply.code(error.statusCode).send(createErrorEnvelope(error.code, requestId));
    throw error;
  };

  app.post<{ Querystring: { kind?: string } }>(
    '/api/v1/verification/documents',
    { config: { right: 'manage_members' }, bodyLimit: deps.maxBytes + 1024 },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      const header = request.headers['idempotency-key'];
      const key = typeof header === 'string' ? header.trim() : '';
      if (!key || key.length > 128) {
        return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));
      }
      try {
        const kind = parseKind(request.query.kind);
        if (!Buffer.isBuffer(request.body)) {
          return reply.code(415).send(createErrorEnvelope('UNSUPPORTED_MEDIA_TYPE', request.id));
        }
        const result = await uploadDocument(deps, {
          idempotencyKey: key,
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          kind,
          declaredContentType: String(request.headers['content-type'] ?? ''),
          bytes: request.body,
        });
        return reply.code(result.created ? 201 : 200).send({ document: result.document });
      } catch (error) {
        return fail(error, request.id, reply);
      }
    },
  );

  app.get('/api/v1/verification', { config: { right: 'manage_members', readOnly: true } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    try {
      return await getVerification(deps, auth.membership.institutionId);
    } catch (error) {
      return fail(error, request.id, reply);
    }
  });

  app.post('/api/v1/verification/submit', { config: { right: 'manage_members' } }, async (request, reply) => {
    const auth = request.authContext;
    if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    try {
      return await submitVerification(deps, {
        institutionId: auth.membership.institutionId,
        actorUserId: auth.membership.appUserId,
      });
    } catch (error) {
      return fail(error, request.id, reply);
    }
  });

  app.get<{ Params: { id: string } }>(
    '/api/v1/verification/documents/:id',
    { config: { right: 'manage_members', readOnly: true } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      try {
        const blob = await readDocument(deps, { institutionId: auth.membership.institutionId, id: request.params.id });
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
}
