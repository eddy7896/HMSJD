import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuditEventInput {
  institutionId: string;
  actorUserId: string;
  onBehalfOfUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

/** The open request-wide transaction, if any. Store calls made inside it share one connection. */
interface AmbientTransaction {
  institutionId: string;
  client: PoolClient;
}
const ambient = new AsyncLocalStorage<AmbientTransaction>();

/** Thrown inside a unit of work to undo everything it wrote, yet still hand a value back to the caller. */
export class RollbackWith<T> extends Error {
  readonly value: T;
  constructor(value: T) {
    super('rollback');
    this.value = value;
  }
}

/**
 * Runs everything the callback does, across any number of store calls, in ONE transaction scoped to
 * one institution: all of it is saved, or none of it (ADR-0006, E-SYNC). If the callback throws,
 * the transaction is rolled back. Throw RollbackWith(value) to roll back and still return value.
 * Calls to withTenantTransaction for the same institution inside the callback join this transaction.
 */
export async function runInTenantUnit<T>(pool: Pool, institutionId: string, fn: () => Promise<T>): Promise<T> {
  if (!UUID_RE.test(institutionId)) {
    throw new RangeError('institutionId must be a valid UUID');
  }
  const existing = ambient.getStore();
  if (existing?.institutionId === institutionId) {
    return fn();
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.institution_id', $1, true)`, [institutionId]);
    const result = await ambient.run({ institutionId, client }, fn);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof RollbackWith) {
      return error.value as T;
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Runs a callback on a connection scoped to a single institution (ADR-0001). Inside a unit of work
 * for the same institution it joins that transaction; otherwise it opens its own.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  institutionId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!UUID_RE.test(institutionId)) {
    throw new RangeError('institutionId must be a valid UUID');
  }

  const joined = ambient.getStore();
  if (joined && joined.institutionId === institutionId) {
    return fn(joined.client);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.institution_id', $1, true)`, [institutionId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Runs one statement on the open unit of work's connection if there is one, else on the pool. */
export async function queryAmbient<R extends import('pg').QueryResultRow>(
  pool: Pool,
  text: string,
  values: unknown[],
): Promise<import('pg').QueryResult<R>> {
  const joined = ambient.getStore();
  return (joined?.client ?? pool).query<R>(text, values);
}

/**
 * Appends an audit_event row inside the active tenant transaction (ADR-0006).
 */
export async function writeAuditEvent(client: PoolClient, event: AuditEventInput): Promise<void> {
  await client.query(
    `INSERT INTO audit_event (institution_id, actor_user_id, on_behalf_of_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      event.institutionId,
      event.actorUserId,
      event.onBehalfOfUserId ?? null,
      event.action,
      event.entityType,
      event.entityId ?? null,
      JSON.stringify(event.metadata ?? {}),
    ],
  );
}

/**
 * Runs a callback in a transaction with the given per-transaction settings and no mosque scope.
 * Used only for "my own" lookups across mosques (my memberships, invites sent to my phone), where
 * row-level policies match on app.firebase_uid or app.phone_e164 instead of app.institution_id.
 */
export async function withCallerTransaction<T>(
  pool: Pool,
  settings: { firebaseUid?: string; phoneE164?: string },
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.firebase_uid', $1, true), set_config('app.phone_e164', $2, true)`, [
      settings.firebaseUid ?? '',
      settings.phoneE164 ?? '',
    ]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Audit rows keep entity ids as uuids; anything else is kept in the metadata instead. */
export async function appendAuditEvent(
  pool: Pool,
  event: {
    institutionId: string;
    actorUserId: string;
    action: string;
    entityType: string;
    entityId: string | null;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  const isUuid = event.entityId !== null && UUID_RE.test(event.entityId);
  const hex32 = event.entityId !== null && /^[0-9a-f]{32}$/i.test(event.entityId);
  await withTenantTransaction(pool, event.institutionId, (client) =>
    writeAuditEvent(client, {
      institutionId: event.institutionId,
      actorUserId: event.actorUserId,
      action: event.action,
      entityType: event.entityType,
      entityId: isUuid || hex32 ? event.entityId : null,
      metadata:
        isUuid || hex32 || event.entityId === null ? event.metadata : { ...event.metadata, entityRef: event.entityId },
    }),
  );
}
