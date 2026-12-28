import { randomUUID } from 'node:crypto';

export type DocumentKind = 'registration_certificate' | 'president_id' | 'other';
export const DOCUMENT_KINDS: readonly DocumentKind[] = ['registration_certificate', 'president_id', 'other'];

export interface DocumentRecord {
  id: string;
  institutionId: string;
  kind: DocumentKind;
  blobKey: string;
  contentType: string;
  byteSize: number;
  uploadedByUserId: string;
  createdAt: string;
}

export interface AddDocumentInput {
  /** Optional so the service can derive the blob key from the id before the row exists. */
  id?: string;
  institutionId: string;
  kind: DocumentKind;
  blobKey: string;
  contentType: string;
  byteSize: number;
  uploadedByUserId: string;
}

/** Verification documents are personal data: every call is scoped to one mosque. */
export interface VerificationStore {
  addDocument(input: AddDocumentInput): Promise<DocumentRecord>;
  listDocuments(institutionId: string): Promise<DocumentRecord[]>;
  findDocument(institutionId: string, id: string): Promise<DocumentRecord | null>;
  submit(institutionId: string): Promise<void>;
  /** When the documents were last sent, and when the owner last decided (null: never). */
  getSubmission(institutionId: string): Promise<{ submittedAt: string | null; decidedAt: string | null }>;
  /**
   * Records the owner's decision time, only when a submission is waiting (sent and not decided since).
   * False when nothing is waiting. Atomic, so two decisions on one submission cannot both succeed.
   */
  markDecided(institutionId: string): Promise<boolean>;
}

/** A masjid waits for the owner while its latest submission is newer than the latest decision. */
export const isAwaitingDecision = (s: { submittedAt: string | null; decidedAt: string | null }): boolean =>
  s.submittedAt !== null && (s.decidedAt === null || Date.parse(s.submittedAt) > Date.parse(s.decidedAt));

export class InMemoryVerificationStore implements VerificationStore {
  private readonly docs: DocumentRecord[] = [];
  private readonly submissions = new Map<string, { submittedAt: string; decidedAt: string | null }>();
  private lastTick = 0;

  /** Strictly increasing times, so a submit right after a decision is always later (as in PostgreSQL). */
  private tick(): string {
    this.lastTick = Math.max(Date.now(), this.lastTick + 1);
    return new Date(this.lastTick).toISOString();
  }

  async addDocument(input: AddDocumentInput): Promise<DocumentRecord> {
    const row: DocumentRecord = {
      ...input,
      id: input.id ?? randomUUID().replaceAll('-', ''),
      createdAt: new Date().toISOString(),
    };
    this.docs.push(row);
    return { ...row };
  }

  async listDocuments(institutionId: string): Promise<DocumentRecord[]> {
    return this.docs.filter((d) => d.institutionId === institutionId).map((d) => ({ ...d }));
  }

  async findDocument(institutionId: string, id: string): Promise<DocumentRecord | null> {
    const hit = this.docs.find((d) => d.institutionId === institutionId && d.id === id);
    return hit ? { ...hit } : null;
  }

  async submit(institutionId: string): Promise<void> {
    const prev = this.submissions.get(institutionId);
    this.submissions.set(institutionId, { submittedAt: this.tick(), decidedAt: prev?.decidedAt ?? null });
  }

  async getSubmission(institutionId: string): Promise<{ submittedAt: string | null; decidedAt: string | null }> {
    const s = this.submissions.get(institutionId);
    return { submittedAt: s?.submittedAt ?? null, decidedAt: s?.decidedAt ?? null };
  }

  async markDecided(institutionId: string): Promise<boolean> {
    const s = this.submissions.get(institutionId);
    if (!s || !isAwaitingDecision(s)) return false;
    s.decidedAt = this.tick();
    return true;
  }
}
