import type { FastifyInstance } from 'fastify';

/**
 * Registers the public health check route under /api/v1/health.
 */
export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/health', { config: { public: true } }, async () => {
    return { status: 'ok' };
  });
}
