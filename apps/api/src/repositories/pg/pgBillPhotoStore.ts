import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { withTenantTransaction } from '../../db/tenantTx.ts';
import type { BillPhotoRecord, BillPhotoStore } from '../billPhotoRepository.ts';

interface Row {
  ref: string;
  institution_id: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  created_by_user_id: string;
  idempotency_key: string;
}

const COLS = 'ref, institution_id, content_type, size_bytes, sha256, created_by_user_id, idempotency_key';

const toRecord = (r: Row): BillPhotoRecord => ({
  ref: r.ref,
  institutionId: r.institution_id,
  contentType: r.content_type,
  sizeBytes: r.size_bytes,
  sha256: r.sha256,
  createdByUserId: r.created_by_user_id,
  idempotencyKey: r.idempotency_key,
});

export class PgBillPhotoStore implements BillPhotoStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async insert(input: Omit<BillPhotoRecord, 'ref'> & { ref?: string }): Promise<BillPhotoRecord> {
    const ref = input.ref ?? randomUUID().replaceAll('-', '');
    return withTenantTransaction(this.pool, input.institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `INSERT INTO bill_photo (ref, institution_id, content_type, size_bytes, sha256, created_by_user_id, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
        [
          ref,
          input.institutionId,
          input.contentType,
          input.sizeBytes,
          input.sha256,
          input.createdByUserId,
          input.idempotencyKey,
        ],
      );
      return toRecord(rows[0]);
    });
  }

  async findByRef(institutionId: string, ref: string): Promise<BillPhotoRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(`SELECT ${COLS} FROM bill_photo WHERE institution_id = $1 AND ref = $2`, [
        institutionId,
        ref,
      ]);
      return rows[0] ? toRecord(rows[0]) : null;
    });
  }

  async findByIdempotencyKey(institutionId: string, key: string): Promise<BillPhotoRecord | null> {
    return withTenantTransaction(this.pool, institutionId, async (c) => {
      const { rows } = await c.query<Row>(
        `SELECT ${COLS} FROM bill_photo WHERE institution_id = $1 AND idempotency_key = $2`,
        [institutionId, key],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    });
  }
}
