import type { FastifyInstance } from 'fastify';

/** Local staff-web dev and preview servers; used only outside production. */
export const DEV_CORS_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
];

const ALLOWED_HEADERS = 'Authorization, Content-Type, Idempotency-Key, X-Institution-Id';
const ALLOWED_METHODS = 'GET, POST, PATCH, OPTIONS';

/**
 * Reads CORS_ALLOWED_ORIGINS (comma-separated exact origins). Never a wildcard.
 */
export function resolveCorsOrigins(nodeEnv: string, env: string | undefined): string[] {
  const configured = (env ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o !== '*');
  return nodeEnv === 'production' ? configured : [...DEV_CORS_ORIGINS, ...configured];
}

/**
 * Exact-match origin allowlist. Preflight is answered before authentication; real requests still go through
 * the auth guard (ADR-0003). Registered before the auth guard.
 */
export function registerCors(app: FastifyInstance, allowedOrigins: string[]): void {
  const allowed = new Set(allowedOrigins);
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (typeof origin !== 'string' || !allowed.has(origin)) return;

    reply.header('Vary', 'Origin');
    reply.header('Access-Control-Allow-Origin', origin);

    if (request.method === 'OPTIONS' && request.headers['access-control-request-method']) {
      reply.header('Access-Control-Allow-Methods', ALLOWED_METHODS);
      reply.header('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      reply.header('Access-Control-Max-Age', '600');
      return reply.code(204).send();
    }
  });
}
