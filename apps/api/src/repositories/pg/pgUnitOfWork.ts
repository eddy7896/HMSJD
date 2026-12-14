import type { Pool } from 'pg';
import { runInTenantUnit } from '../../db/tenantTx.ts';
import type { UnitOfWork } from '../unitOfWork.ts';

/** One PostgreSQL transaction per request: every store call inside it commits together or not at all. */
export class PgUnitOfWork implements UnitOfWork {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  run<T>(institutionId: string, fn: () => Promise<T>): Promise<T> {
    return runInTenantUnit(this.pool, institutionId, fn);
  }
}
