import { createApiPool } from '../db/pool.ts';
import { isMainModule } from './isMain.ts';
import { InMemoryMemberStore } from '../repositories/memberRepository.ts';
import { PgMemberStore } from '../repositories/pg/pgMemberStore.ts';
import { setupMosqueAndFirstPresident } from '../services/memberService.ts';

/**
 * Platform admin CLI entrypoint for setting up a mosque and its first president (ADR-0003).
 * Usage: node --experimental-strip-types src/cli/setupMosque.ts "<Mosque Name>" "<+91...>"
 */
export async function runSetupCli(argv: string[]): Promise<void> {
  const [institutionName, presidentPhoneE164] = argv;
  if (!institutionName || !presidentPhoneE164) {
    throw new Error('Usage: setupMosque <institutionName> <presidentPhoneE164>');
  }

  // Without DATABASE_URL this only dry-runs against memory; nothing is saved.
  const pool = process.env.DATABASE_URL ? createApiPool(process.env.DATABASE_URL, 2) : null;
  const store = pool ? new PgMemberStore(pool) : new InMemoryMemberStore();
  const result = await setupMosqueAndFirstPresident(store, {
    institutionName,
    presidentPhoneE164,
    adminActorUid: process.env.PLATFORM_ADMIN_UID ?? 'platform-admin',
  });

  console.log(
    JSON.stringify({ institutionId: result.institution.id, inviteId: result.invite.id, saved: pool !== null }),
  );
  await pool?.end();
}

if (isMainModule(import.meta.url, process.argv[1])) {
  runSetupCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
