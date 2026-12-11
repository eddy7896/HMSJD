import { randomUUID } from 'node:crypto';

export interface BillPhotoRecord {
  ref: string;
  institutionId: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  createdByUserId: string;
  idempotencyKey: string;
}

export interface BillPhotoStore {
  insert(input: Omit<BillPhotoRecord, 'ref'> & { ref?: string }): Promise<BillPhotoRecord>;
  findByRef(institutionId: string, ref: string): Promise<BillPhotoRecord | null>;
  findByIdempotencyKey(institutionId: string, key: string): Promise<BillPhotoRecord | null>;
}

/** In-memory metadata store; every lookup is scoped to one mosque. */
export class InMemoryBillPhotoStore implements BillPhotoStore {
  private readonly rows: BillPhotoRecord[] = [];

  async insert(input: Omit<BillPhotoRecord, 'ref'> & { ref?: string }): Promise<BillPhotoRecord> {
    const row: BillPhotoRecord = { ...input, ref: input.ref ?? randomUUID().replaceAll('-', '') };
    this.rows.push(row);
    return { ...row };
  }

  async findByRef(institutionId: string, ref: string): Promise<BillPhotoRecord | null> {
    const hit = this.rows.find((r) => r.institutionId === institutionId && r.ref === ref);
    return hit ? { ...hit } : null;
  }

  async findByIdempotencyKey(institutionId: string, key: string): Promise<BillPhotoRecord | null> {
    const hit = this.rows.find((r) => r.institutionId === institutionId && r.idempotencyKey === key);
    return hit ? { ...hit } : null;
  }
}
