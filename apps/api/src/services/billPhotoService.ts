import { createHash } from 'node:crypto';
import type { BillPhotoRecord, BillPhotoStore } from '../repositories/billPhotoRepository.ts';
import type { Phase2Store } from '../repositories/phase2Repository.ts';
import type { BlobStore } from '../storage/blobStore.ts';
import { ServiceError } from './memberService.ts';

export const DEFAULT_BILL_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Identifies the real file type from its first bytes; the declared type must agree. */
export function sniffImageType(bytes: Buffer): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export interface BillPhotoView {
  ref: string;
  contentType: string;
  sizeBytes: number;
}

function view(r: BillPhotoRecord): BillPhotoView {
  return { ref: r.ref, contentType: r.contentType, sizeBytes: r.sizeBytes };
}

/**
 * Stores one bill photo for one mosque. A retry with the same idempotency key returns the first result, so an
 * interrupted upload can be repeated without creating a second file (ADR-0008).
 */
export async function uploadBillPhoto(
  deps: { photos: BillPhotoStore; blobs: BlobStore; phase2Store: Phase2Store; maxBytes: number },
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    declaredContentType: string;
    bytes: Buffer;
  },
): Promise<{ created: boolean; photo: BillPhotoView }> {
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const blobKey = (ref: string) => `${input.institutionId}/${ref}`.replace(/[^A-Za-z0-9_/-]/g, '');
  const existing = await deps.photos.findByIdempotencyKey(input.institutionId, input.idempotencyKey);
  if (existing) {
    // The same key with a different file is a mistake, not a retry (ADR-0008).
    if (existing.sha256 !== sha256) {
      throw new ServiceError('IDEMPOTENCY_CONFLICT', 409, 'Idempotency-Key reused with a different file');
    }
    // Heal a lost file: the row says it was stored, so put the same bytes back if the store has nothing.
    if (!(await deps.blobs.get(blobKey(existing.ref)))) {
      await deps.blobs.put(blobKey(existing.ref), input.bytes, existing.contentType);
    }
    return { created: false, photo: view(existing) };
  }

  if (input.bytes.length === 0) throw new ServiceError('VALIDATION_FAILED', 400, 'Empty file');
  if (input.bytes.length > deps.maxBytes) throw new ServiceError('FILE_TOO_LARGE', 413, 'File is too large');
  const real = sniffImageType(input.bytes);
  if (!real || real !== input.declaredContentType.split(';')[0].trim().toLowerCase()) {
    throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', 415, 'Only JPEG, PNG or WebP photos are accepted');
  }

  // The reference comes from the mosque and the key, so a retry after a crash writes the same file again
  // instead of leaving a second orphan behind. The file is written before the row; no row means not stored.
  const ref = createHash('sha256').update(`${input.institutionId}:${input.idempotencyKey}`).digest('hex').slice(0, 32);
  await deps.blobs.put(blobKey(ref), input.bytes, real);
  const record = await deps.photos.insert({
    ref,
    institutionId: input.institutionId,
    contentType: real,
    sizeBytes: input.bytes.length,
    sha256,
    createdByUserId: input.actorUserId,
    idempotencyKey: input.idempotencyKey,
  });
  await deps.phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'bill_photo.upload',
    entityType: 'bill_photo',
    entityId: record.ref,
    metadata: { sizeBytes: record.sizeBytes, contentType: record.contentType },
  });
  return { created: true, photo: view(record) };
}

/**
 * Reads a photo only inside the caller's own mosque; another mosque's reference looks like it does not exist.
 */
export async function readBillPhoto(
  deps: { photos: BillPhotoStore; blobs: BlobStore },
  input: { institutionId: string; ref: string },
): Promise<{ bytes: Buffer; contentType: string }> {
  const record = await deps.photos.findByRef(input.institutionId, input.ref);
  if (!record) throw new ServiceError('BILL_PHOTO_NOT_FOUND', 404, 'Bill photo not found');
  const blob = await deps.blobs.get(`${record.institutionId}/${record.ref}`.replace(/[^A-Za-z0-9_/-]/g, ''));
  if (!blob) throw new ServiceError('BILL_PHOTO_NOT_FOUND', 404, 'Bill photo not found');
  return blob;
}
