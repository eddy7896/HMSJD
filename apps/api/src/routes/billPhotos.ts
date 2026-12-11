import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import type { BillPhotoStore } from '../repositories/billPhotoRepository.ts';
import type { Phase2Store } from '../repositories/phase2Repository.ts';
import { readBillPhoto, uploadBillPhoto } from '../services/billPhotoService.ts';
import { ServiceError } from '../services/memberService.ts';
import type { BlobStore } from '../storage/blobStore.ts';

/**
 * Registers P2-3 bill photo routes. Upload needs the voucher-creating right; viewing needs the right to read
 * beneficiary names, so a photo is never shown to a role that cannot see the name (ADR-0003 item 3).
 */
export async function registerBillPhotoRoutes(
  app: FastifyInstance,
  deps: { photos: BillPhotoStore; blobs: BlobStore; phase2Store: Phase2Store; maxBytes: number },
): Promise<void> {
  // Encapsulated so the raw-body parsers and the too-large answer apply to these routes only.
  await app.register(async (scope) => {
    registerInScope(scope, deps);
  });
}

function registerInScope(
  app: FastifyInstance,
  deps: { photos: BillPhotoStore; blobs: BlobStore; phase2Store: Phase2Store; maxBytes: number },
): void {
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

  // Raw image bodies. The auth guard runs before body parsing, so anonymous callers never upload.
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) {
    app.addContentTypeParser(type, { parseAs: 'buffer', bodyLimit: deps.maxBytes + 1024 }, (_req, body, done) =>
      done(null, body),
    );
  }

  app.post(
    '/api/v1/bill-photos',
    { config: { right: 'record_money_create_vouchers' }, bodyLimit: deps.maxBytes + 1024 },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      const header = request.headers['idempotency-key'];
      const key = typeof header === 'string' ? header.trim() : '';
      if (!key || key.length > 128) {
        return reply.code(400).send(createErrorEnvelope('IDEMPOTENCY_KEY_REQUIRED', request.id));
      }
      if (!Buffer.isBuffer(request.body)) {
        return reply.code(415).send(createErrorEnvelope('UNSUPPORTED_MEDIA_TYPE', request.id));
      }
      try {
        const result = await uploadBillPhoto(deps, {
          institutionId: auth.membership.institutionId,
          actorUserId: auth.membership.appUserId,
          idempotencyKey: key,
          declaredContentType: String(request.headers['content-type'] ?? ''),
          bytes: request.body,
        });
        return reply.code(result.created ? 201 : 200).send({ billPhoto: result.photo });
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );

  app.get<{ Params: { ref: string } }>(
    '/api/v1/bill-photos/:ref',
    { config: { right: 'read_beneficiary_names', readOnly: true } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      try {
        const blob = await readBillPhoto(deps, {
          institutionId: auth.membership.institutionId,
          ref: request.params.ref,
        });
        return reply
          .header('content-type', blob.contentType)
          .header('cache-control', 'private, no-store')
          .header('x-content-type-options', 'nosniff')
          .send(blob.bytes);
      } catch (error) {
        if (error instanceof ServiceError) {
          return reply.code(error.statusCode).send(createErrorEnvelope(error.code, request.id));
        }
        throw error;
      }
    },
  );
}
