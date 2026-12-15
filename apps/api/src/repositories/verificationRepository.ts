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
  getSubmission(institutionId: string): Promise<{ submittedAt: string | null }>;
}

export class InMemoryVerificationStore implements VerificationStore {
  private readonly docs: DocumentRecord[] = [];
  private readonly submissions = new Map<string, string>();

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
    this.submissions.set(institutionId, new Date().toISOString());
  }

  async getSubmission(institutionId: string): Promise<{ submittedAt: string | null }> {
    return { submittedAt: this.submissions.get(institutionId) ?? null };
  }
}
