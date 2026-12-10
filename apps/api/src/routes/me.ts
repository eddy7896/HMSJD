import type { FastifyInstance } from 'fastify';

/**
 * Registers the authenticated /api/v1/me route returning the caller's active institution membership.
 */
export async function registerMeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/me', { config: { right: 'read_published_reports' } }, async (request) => {
    const auth = request.authContext;
    return {
      institutionId: auth?.membership.institutionId,
      role: auth?.membership.role,
    };
  });
}
