import { createHash } from 'node:crypto';
import type { MemberStore } from '../repositories/memberRepository.ts';
import type { Phase2Store } from '../repositories/phase2Repository.ts';
import {
  DOCUMENT_KINDS,
  type DocumentKind,
  type DocumentRecord,
  type VerificationStore,
} from '../repositories/verificationRepository.ts';
import type { BlobStore } from '../storage/blobStore.ts';
import { sniffImageType } from './billPhotoService.ts';
import { ServiceError } from './memberService.ts';

export interface VerificationDeps {
  verification: VerificationStore;
  blobs: BlobStore;
  phase2Store: Phase2Store;
  memberStore: MemberStore;
  maxBytes: number;
}

/** A document as the president sees it: no bytes, no storage key. */
export interface DocumentView {
  id: string;
  kind: DocumentKind;
  contentType: string;
  byteSize: number;
  createdAt: string;
}

const view = (d: DocumentRecord): DocumentView => ({
  id: d.id,
  kind: d.kind,
  contentType: d.contentType,
  byteSize: d.byteSize,
  createdAt: d.createdAt,
});

const safeKey = (key: string) => key.replace(/[^A-Za-z0-9_/-]/g, '');

function sniffType(bytes: Buffer): string | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return sniffImageType(bytes);
}

export function parseKind(value: unknown): DocumentKind {
  if (typeof value === 'string' && (DOCUMENT_KINDS as readonly string[]).includes(value)) return value as DocumentKind;
  throw new ServiceError('VALIDATION_FAILED', 400, 'Unknown document kind');
}

async function requireOpen(deps: VerificationDeps, institutionId: string) {
  const inst = await deps.memberStore.findInstitution(institutionId);
  if (!inst) throw new ServiceError('INSTITUTION_NOT_FOUND', 404, 'Mosque not found');
  if (inst.status === 'verified') throw new ServiceError('ALREADY_VERIFIED', 409, 'This masjid is already verified');
  return inst;
}

/** Stores one verification document. The audit row records kind, type and size only, never the file. */
export async function uploadDocument(
  deps: VerificationDeps,
  input: {
    institutionId: string;
    actorUserId: string;
    idempotencyKey: string;
    kind: DocumentKind;
    declaredContentType: string;
    bytes: Buffer;
  },
): Promise<{ created: boolean; document: DocumentView }> {
  await requireOpen(deps, input.institutionId);
  // The id comes from the mosque and the key, so a retry finds the same document and writes nothing twice.
  const id = createHash('sha256')
    .update(`verification:${input.institutionId}:${input.idempotencyKey}`)
    .digest('hex')
    .slice(0, 32);
  const blobKey = safeKey(`${input.institutionId}/verification/${id}`);
  // Validate first, so a retry can never write unchecked bytes (not even to heal a lost file).
  if (input.bytes.length === 0) throw new ServiceError('VALIDATION_FAILED', 400, 'Empty file');
  if (input.bytes.length > deps.maxBytes) throw new ServiceError('FILE_TOO_LARGE', 413, 'File is too large');
  const real = sniffType(input.bytes);
  if (!real || real !== input.declaredContentType.split(';')[0].trim().toLowerCase()) {
    throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', 415, 'Only JPEG, PNG, WebP or PDF files are accepted');
  }
  const existing = await deps.verification.findDocument(input.institutionId, id);
  if (existing) {
    // The retry must be the same kind of file that was stored.
    if (existing.contentType !== real)
      throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', 415, 'The retry does not match the stored file type');
    // Heal a lost file: the row says it was stored, so put the same bytes back if the store has nothing.
    if (!(await deps.blobs.get(existing.blobKey)))
      await deps.blobs.put(existing.blobKey, input.bytes, existing.contentType);
    return { created: false, document: view(existing) };
  }
  // The file is written before the row; no row means not stored.
  await deps.blobs.put(blobKey, input.bytes, real);
  const record = await deps.verification.addDocument({
    id,
    institutionId: input.institutionId,
    kind: input.kind,
    blobKey,
    contentType: real,
    byteSize: input.bytes.length,
    uploadedByUserId: input.actorUserId,
  });
  await deps.phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'verification.document_upload',
    entityType: 'verification_document',
    entityId: record.id,
    metadata: { kind: record.kind, contentType: record.contentType, byteSize: record.byteSize },
  });
  return { created: true, document: view(record) };
}

/** Status, the decision reason (this mosque's own president only), submission state and the document list. */
export async function getVerification(deps: VerificationDeps, institutionId: string) {
  const inst = await deps.memberStore.findInstitution(institutionId);
  if (!inst) throw new ServiceError('INSTITUTION_NOT_FOUND', 404, 'Mosque not found');
  const documents = await deps.verification.listDocuments(institutionId);
  const { submittedAt } = await deps.verification.getSubmission(institutionId);
  return {
    status: inst.status,
    statusReason: inst.statusReason,
    submitted: submittedAt !== null,
    submittedAt,
    documents: documents.map(view),
  };
}

export async function submitVerification(
  deps: VerificationDeps,
  input: { institutionId: string; actorUserId: string },
): Promise<{ submittedAt: string }> {
  await requireOpen(deps, input.institutionId);
  if ((await deps.verification.listDocuments(input.institutionId)).length === 0) {
    throw new ServiceError('NO_DOCUMENTS', 409, 'Upload at least one document first');
  }
  await deps.verification.submit(input.institutionId);
  const { submittedAt } = await deps.verification.getSubmission(input.institutionId);
  await deps.phase2Store.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'verification.submit',
    entityType: 'institution',
    entityId: input.institutionId,
    metadata: {},
  });
  return { submittedAt: submittedAt ?? new Date().toISOString() };
}

export async function readDocument(
  deps: VerificationDeps,
  input: { institutionId: string; id: string },
): Promise<{ bytes: Buffer; contentType: string }> {
  const record = await deps.verification.findDocument(input.institutionId, input.id);
  if (!record) throw new ServiceError('DOCUMENT_NOT_FOUND', 404, 'Document not found');
  const blob = await deps.blobs.get(record.blobKey);
  if (!blob) throw new ServiceError('DOCUMENT_NOT_FOUND', 404, 'Document not found');
  return blob;
}
