import type { InstitutionRecord, MemberStore } from '../repositories/memberRepository.ts';
import type { UnitOfWork } from '../repositories/unitOfWork.ts';
import { isAwaitingDecision, type VerificationStore } from '../repositories/verificationRepository.ts';
import type { BlobStore } from '../storage/blobStore.ts';
import { ServiceError } from './serviceError.ts';

/**
 * The platform owner's work: see which masjids sent documents, read them, and verify or reject.
 * The only code that calls MemberStore.setInstitutionStatus; reached from the owner-only platform routes
 * and the verify CLI, never from a masjid route.
 *
 * Verification rows are secured per masjid (FORCE ROW LEVEL SECURITY on app.institution_id). The owner is
 * given no way around that: every read here goes through the stores, which open a tenant transaction for
 * one masjid at a time.
 */
export interface PlatformDeps {
  memberStore: MemberStore;
  verificationStore: VerificationStore;
  unitOfWork: UnitOfWork;
}

export interface QueueItem {
  id: string;
  name: string;
  town: string | null;
  status: InstitutionRecord['status'];
  statusReason: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  /** Facts only: never bytes, storage keys or who uploaded. */
  documents: Array<{ id: string; kind: string; contentType: string; byteSize: number; createdAt: string }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOC_ID_RE = /^[0-9a-f]{32}$/;
export const MAX_REASON_LENGTH = 500;

const notFound = () => new ServiceError('INSTITUTION_NOT_FOUND', 404, 'Mosque not found');

async function toItem(deps: PlatformDeps, inst: InstitutionRecord): Promise<QueueItem> {
  const [submission, documents] = await Promise.all([
    deps.verificationStore.getSubmission(inst.id),
    deps.verificationStore.listDocuments(inst.id),
  ]);
  return {
    id: inst.id,
    name: inst.name,
    town: inst.town ?? null,
    status: inst.status,
    statusReason: inst.statusReason,
    submittedAt: submission.submittedAt,
    decidedAt: submission.decidedAt,
    documents: documents.map((d) => ({
      id: d.id,
      kind: d.kind,
      contentType: d.contentType,
      byteSize: d.byteSize,
      createdAt: d.createdAt,
    })),
  };
}

/** Masjids whose latest submission has had no decision yet, oldest first. A verified masjid cannot submit. */
export async function listAwaitingDecision(deps: PlatformDeps): Promise<QueueItem[]> {
  const candidates = await deps.memberStore.listInstitutionsByStatus(['pending', 'rejected']);
  const items: QueueItem[] = [];
  for (const inst of candidates) {
    const submission = await deps.verificationStore.getSubmission(inst.id);
    if (isAwaitingDecision(submission)) items.push(await toItem(deps, inst));
  }
  return items.sort((a, b) => Date.parse(a.submittedAt ?? '') - Date.parse(b.submittedAt ?? ''));
}

/** One masjid with its submission and document facts, whatever its status. */
export async function showInstitution(deps: PlatformDeps, id: string): Promise<QueueItem> {
  if (!UUID_RE.test(id)) throw notFound();
  const inst = await deps.memberStore.findInstitution(id);
  if (!inst) throw notFound();
  return toItem(deps, inst);
}

/** Finds a document by id in whichever masjid holds it, one masjid's tenant transaction at a time. */
export async function readDocumentAnyMasjid(
  deps: PlatformDeps & { blobs: BlobStore },
  id: string,
): Promise<{ bytes: Buffer; contentType: string }> {
  const missing = new ServiceError('DOCUMENT_NOT_FOUND', 404, 'Document not found');
  if (!DOC_ID_RE.test(id)) throw missing;
  const all = await deps.memberStore.listInstitutionsByStatus(['pending', 'rejected', 'verified']);
  for (const inst of all) {
    const record = await deps.verificationStore.findDocument(inst.id, id);
    if (record) {
      const blob = await deps.blobs.get(record.blobKey);
      if (!blob) throw missing;
      return blob;
    }
  }
  throw missing;
}

export type Decision = 'verified' | 'rejected';

/** Checks the request body: a known decision, and a reason (required to reject, at most 500 characters). */
export function parseDecision(body: unknown): { decision: Decision; reason: string | null } {
  const b = (body ?? {}) as { decision?: unknown; reason?: unknown };
  if (b.decision !== 'verified' && b.decision !== 'rejected') {
    throw new ServiceError('VALIDATION_FAILED', 400, 'decision must be verified or rejected');
  }
  if (b.reason !== undefined && b.reason !== null && typeof b.reason !== 'string') {
    throw new ServiceError('VALIDATION_FAILED', 400, 'reason must be text');
  }
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (reason.length > MAX_REASON_LENGTH) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'reason is too long');
  }
  if (b.decision === 'rejected') {
    if (!reason) throw new ServiceError('REASON_REQUIRED', 400, 'A reason is required to reject');
    return { decision: 'rejected', reason };
  }
  // A verified masjid carries no reason; an old rejection reason is cleared.
  return { decision: 'verified', reason: null };
}

/**
 * Records the owner's decision in one transaction scoped to that masjid: the submission is marked decided
 * (only if one is waiting), the status and reason change, and the audit row names the owner.
 */
export async function decide(
  deps: PlatformDeps,
  input: {
    institutionId: string;
    decision: Decision;
    reason: string | null;
    actorUid: string;
    actorPhone: string | null;
  },
): Promise<{ id: string; status: Decision; statusReason: string | null }> {
  if (!UUID_RE.test(input.institutionId)) throw notFound();
  if (!(await deps.memberStore.findInstitution(input.institutionId))) throw notFound();
  // The audit row needs an app user for the owner; created once, outside the masjid's transaction.
  await deps.memberStore.upsertUser(input.actorUid, input.actorPhone);
  await deps.unitOfWork.run(input.institutionId, async () => {
    if (!(await deps.verificationStore.markDecided(input.institutionId))) {
      throw new ServiceError('NOT_SUBMITTED', 409, 'Nothing was submitted since the last decision');
    }
    await deps.memberStore.setInstitutionStatus(input.institutionId, input.decision, input.reason, input.actorUid);
  });
  return { id: input.institutionId, status: input.decision, statusReason: input.reason };
}
