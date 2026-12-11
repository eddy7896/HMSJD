import pg from 'pg';

/** The least-privileged role the API runs as. Row-level security applies to it (ADR-0001). */
export const API_DB_ROLE = 'hmsjd_api';

/**
 * Creates a connection pool. Every connection starts as the restricted API role (a startup
 * setting, so no query can run before it), which means a connection string that logs in as a
 * superuser or owner still cannot bypass row-level security. If the role does not exist,
 * connecting fails rather than falling back to the owner.
 */
export function createApiPool(connectionString: string, max = 10): pg.Pool {
  return new pg.Pool({ connectionString, max, options: `-c role=${API_DB_ROLE}` });
}
