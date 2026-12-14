import { buildApp } from './app.ts';
import { createApiPool } from './db/pool.ts';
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

const app = await buildApp(pool ? createPgStores(pool) : {});
app.addHook('onClose', async () => {
  await pool?.end();
});

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
