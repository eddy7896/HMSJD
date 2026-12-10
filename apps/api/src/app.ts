import Fastify, { type FastifyInstance } from 'fastify';
import { type MembershipLookup, registerAuthGuard } from './plugins/authGuard.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerMeRoutes } from './routes/me.ts';

export interface BuildAppOptions {
  nodeEnv?: string;
  allowTestTokens?: boolean;
  lookupMembership?: MembershipLookup;
}

const defaultLookupMembership: MembershipLookup = async () => null;

/**
 * Builds the Fastify application instance with central auth, tenancy, and route registration.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const allowTestTokens =
    options.allowTestTokens ?? (nodeEnv !== 'production' && process.env.ALLOW_TEST_TOKENS === 'true');

  const app = Fastify({
    logger: nodeEnv !== 'test',
  });

  registerAuthGuard(app, {
    nodeEnv,
    allowTestTokens,
    lookupMembership: options.lookupMembership ?? defaultLookupMembership,
  });

  await registerHealthRoutes(app);
  await registerMeRoutes(app);

  return app;
}
