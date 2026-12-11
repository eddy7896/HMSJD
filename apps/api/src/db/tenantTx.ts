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

/**
 * Runs a callback inside a PostgreSQL transaction scoped to a single institution (ADR-0001).
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  institutionId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!UUID_RE.test(institutionId)) {
    throw new RangeError('institutionId must be a valid UUID');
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
