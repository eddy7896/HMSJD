import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { withTenantTransaction } from '../../db/tenantTx.ts';
import type { AddDocumentInput, DocumentKind, DocumentRecord, VerificationStore } from '../verificationRepository.ts';

interface Row {
  id: string;
  institution_id: string;
  kind: DocumentKind;
  blob_key: string;
  content_type: string;
  byte_size: number;
  uploaded_by_user_id: string;
  created_at: Date;
}

const COLS = 'id, institution_id, kind, blob_key, content_type, byte_size, uploaded_by_user_id, created_at';

const toRecord = (r: Row): DocumentRecord => ({
  id: r.id,
  institutionId: r.institution_id,
  kind: r.kind,
  blobKey: r.blob_key,
  contentType: r.content_type,
  byteSize: r.byte_size,
  uploadedByUserId: r.uploaded_by_user_id,
  createdAt: r.created_at.toISOString(),
});

export class PgVerificationStore implements VerificationStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async addDocument(input: AddDocumentInput): Promise<DocumentRecord> {
    const id = input.id ?? randomUUID().replaceAll('-', '');
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `INSERT INTO verification_document (id, institution_id, kind, blob_key, content_type, byte_size, uploaded_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
        [id, input.institutionId, input.kind, input.blobKey, input.contentType, input.byteSize, input.uploadedByUserId],
      );
      return toRecord(rows[0]);
    });
  }

  async listDocuments(institutionId: string): Promise<DocumentRecord[]> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `SELECT ${COLS} FROM verification_document WHERE institution_id = $1 ORDER BY created_at, id`,
        [institutionId],
      );
      return rows.map(toRecord);
    });
  }

  async findDocument(institutionId: string, id: string): Promise<DocumentRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `SELECT ${COLS} FROM verification_document WHERE institution_id = $1 AND id = $2`,
        [institutionId, id],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    });
  }

  async submit(institutionId: string): Promise<void> {
    await withTenantTransaction(this.pool, institutionId, async (c) => {
      await c.query(
        `INSERT INTO verification_submission (institution_id, submitted_at) VALUES ($1, clock_timestamp())
         ON CONFLICT (institution_id) DO UPDATE SET submitted_at = clock_timestamp()`,
        [institutionId],
      );
    });
  }

  async getSubmission(institutionId: string): Promise<{ submittedAt: string | null; decidedAt: string | null }> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<{ submitted_at: Date; decided_at: Date | null }>(
        'SELECT submitted_at, decided_at FROM verification_submission WHERE institution_id = $1',
        [institutionId],
      );
      return {
        submittedAt: rows[0] ? rows[0].submitted_at.toISOString() : null,
        decidedAt: rows[0]?.decided_at ? rows[0].decided_at.toISOString() : null,
      };
    });
  }

  async markDecided(institutionId: string): Promise<boolean> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      // One conditional update: the row lock makes a second decision on the same submission find nothing.
      const res = await c.query(
        `UPDATE verification_submission SET decided_at = clock_timestamp()
         WHERE institution_id = $1 AND (decided_at IS NULL OR submitted_at > decided_at)`,
        [institutionId],
      );
      return (res.rowCount ?? 0) > 0;
    });
  }
}
