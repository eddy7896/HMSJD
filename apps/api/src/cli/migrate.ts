import { runMigrations } from '../db/migrate.ts';

const url = process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error('Set MIGRATE_DATABASE_URL (or DATABASE_URL) to an owner connection.');
  process.exit(1);
}
const applied = await runMigrations(url);
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
