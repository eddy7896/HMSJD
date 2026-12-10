import Fastify, { type FastifyInstance } from 'fastify';
import { type MembershipLookup, registerAuthGuard } from './plugins/authGuard.ts';
import { InMemoryMemberStore, type MemberStore } from './repositories/memberRepository.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerMeRoutes } from './routes/me.ts';
import { registerMemberRoutes } from './routes/members.ts';

export interface BuildAppOptions {
  nodeEnv?: string;
  allowTestTokens?: boolean;
  memberStore?: MemberStore;
  lookupMembership?: MembershipLookup;
}

/**
 * Builds the Fastify application instance with central auth, tenancy, and route registration.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const allowTestTokens =
    options.allowTestTokens ?? (nodeEnv !== 'production' && process.env.ALLOW_TEST_TOKENS === 'true');
  const memberStore = options.memberStore ?? new InMemoryMemberStore();
  const lookupMembership =
    options.lookupMembership ?? ((uid, institutionId) => memberStore.findMembership(uid, institutionId));

  const app = Fastify({
    logger: nodeEnv !== 'test',
  });

  registerAuthGuard(app, {
    nodeEnv,
    allowTestTokens,
    lookupMembership,
  });

  await registerHealthRoutes(app);
  await registerMeRoutes(app);
  await registerMemberRoutes(app, memberStore);

  return app;
}
