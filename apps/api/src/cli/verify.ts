import { createApiPool } from '../db/pool.ts';
import { isMainModule } from './isMain.ts';
import type { MemberStore } from '../repositories/memberRepository.ts';
import { PgMemberStore } from '../repositories/pg/pgMemberStore.ts';
import { PgUnitOfWork } from '../repositories/pg/pgUnitOfWork.ts';
import { PgVerificationStore } from '../repositories/pg/pgVerificationStore.ts';
import { passThroughUnitOfWork, type UnitOfWork } from '../repositories/unitOfWork.ts';
import type { VerificationStore } from '../repositories/verificationRepository.ts';
import { decide, listAwaitingDecision, parseDecision, showInstitution } from '../services/platformService.ts';
import { ServiceError } from '../services/serviceError.ts';

/**
 * The owner's command-line way to verify masjids, straight against the database (no HTTP).
 * Usage: node --experimental-strip-types src/cli/verify.ts list | show <id> | approve <id> | reject <id> "<reason>"
 *
 * Every decision is audited as one fixed system actor, the app user with firebase uid `platform-owner-cli`
 * (no phone number stored), so CLI decisions are told apart from decisions made through the platform routes.
 */
export const CLI_ACTOR_UID = 'platform-owner-cli';

const USAGE = 'Usage: verify list | show <institutionId> | approve <institutionId> | reject <institutionId> "<reason>"';

export interface VerifyCliDeps {
  memberStore: MemberStore;
  verificationStore: VerificationStore;
  unitOfWork?: UnitOfWork;
  print?: (line: string) => void;
}

export async function runVerifyCli(argv: string[], deps: VerifyCliDeps): Promise<void> {
  const [command, id, ...rest] = argv;
  const print = deps.print ?? ((line: string) => console.log(line));
  const platform = {
    memberStore: deps.memberStore,
    verificationStore: deps.verificationStore,
    unitOfWork: deps.unitOfWork ?? passThroughUnitOfWork,
  };
  switch (command) {
    case 'list':
      print(JSON.stringify(await listAwaitingDecision(platform), null, 2));
      return;
    case 'show':
      if (!id) throw new Error(USAGE);
      print(JSON.stringify(await showInstitution(platform, id), null, 2));
      return;
    case 'approve':
    case 'reject': {
      if (!id) throw new Error(USAGE);
      const { decision, reason } = parseDecision({
        decision: command === 'approve' ? 'verified' : 'rejected',
        reason: rest.join(' '),
      });
      print(
        JSON.stringify(
          await decide(platform, { institutionId: id, decision, reason, actorUid: CLI_ACTOR_UID, actorPhone: null }),
        ),
      );
      return;
    }
    default:
      throw new Error(USAGE);
  }
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is required.');
    process.exit(1);
  }
  const pool = createApiPool(databaseUrl, 2);
  runVerifyCli(process.argv.slice(2), {
    memberStore: new PgMemberStore(pool),
    verificationStore: new PgVerificationStore(pool),
    unitOfWork: new PgUnitOfWork(pool),
  })
    .catch((error: unknown) => {
      if (error instanceof ServiceError) console.error(`${error.code}: ${error.message}`);
      else console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
