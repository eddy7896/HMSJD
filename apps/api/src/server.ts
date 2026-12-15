import { buildApp } from './app.ts';
import { createFirebaseVerifier, resolveFirebaseConfig } from './auth/firebaseVerifier.ts';
import { createApiPool } from './db/pool.ts';
import { assertPlatformOwnerConfig, parsePlatformOwnerPhones } from './plugins/platformOwner.ts';
import { createPgStores } from './repositories/pg/index.ts';

const port = Number(process.env.API_PORT ?? 3001);
const host = process.env.API_HOST ?? '127.0.0.1';

// With DATABASE_URL set, data lives in PostgreSQL (restricted API role, row-level security).
// Without it the API keeps data in memory and loses it on restart: development only.
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl && process.env.NODE_ENV === 'production') {
  console.error('DATABASE_URL is required in production.');
  process.exit(1);
}
const pool = databaseUrl ? createApiPool(databaseUrl) : null;

// Who may verify masjids: comma-separated E.164 numbers. Unset means nobody. Never logged.
// Bad entries, or owner phones with ALLOW_TEST_TOKENS on, stop start-up (buildApp checks again).
let platformOwnerPhones: string[];
try {
  platformOwnerPhones = parsePlatformOwnerPhones(process.env.PLATFORM_OWNER_PHONES);
  assertPlatformOwnerConfig(platformOwnerPhones, process.env.ALLOW_TEST_TOKENS === 'true');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Bad PLATFORM_OWNER_PHONES.');
  process.exit(1);
}

// Real sign-in: with FIREBASE_PROJECT_ID set, tokens are verified by Firebase (revocation checked).
// Production requires it. The SDK reads FIREBASE_AUTH_EMULATOR_HOST itself (never allowed in production).
let tokenVerifier: ReturnType<typeof createFirebaseVerifier> | undefined;
try {
  const firebase = resolveFirebaseConfig(process.env);
  if (firebase.enabled) {
    tokenVerifier = createFirebaseVerifier({ projectId: firebase.projectId });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Bad Firebase settings.');
  process.exit(1);
}

const app = await buildApp({ ...(pool ? createPgStores(pool) : {}), platformOwnerPhones, tokenVerifier });
app.addHook('onClose', async () => {
  await pool?.end();
});

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
