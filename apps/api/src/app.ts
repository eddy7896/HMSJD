import Fastify, { type FastifyInstance } from 'fastify';
import { registerHealthRoutes } from './routes/health.ts';

/**
 * Builds the Fastify application instance without binding a network port.
 */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  await registerHealthRoutes(app);

  return app;
}
