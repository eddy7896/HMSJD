# Runbook: incidents and restore drills

Purpose: what the owner does when something breaks, and how a restore is practised.
Status: draft written 2026-12-11 for task P4-3; restore drill made concrete 2026-12-30. **Nothing here has been run.** There is no server, backup tool or storage account yet, so every step that names one is a placeholder to fill in during P4-1 and P4-2. Rules: [ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md), [ADR-0015](decisions/ADR-0015-operations-backups.md), [ADR-0011](decisions/ADR-0011-privacy-data-protection.md), [ADR-0008](decisions/ADR-0008-offline-sync.md).

## Targets
- Lose at most 1 hour of server data.
- Be running again within 1 day.
- One person (the owner) operates the system and nobody covers when they are away. Write down where the credentials are before the pilot (a second copy in the owner's password manager, per ADR-0012).

## First 15 minutes: any incident
1. **Say what you see.** Who is affected (one phone, one mosque, everyone)? Since when?
2. **Check from outside the server.** Open the public page and call `GET /api/v1/health` from a phone on mobile data. If it answers, the server is up and the problem is elsewhere.
3. **Do not change anything yet.** Note the time, what you saw, and the request ID from any error screen (every error carries one, ADR-0005).
4. **Pick the case below.** If none fits, go to "Unknown problem".
5. **Write the log** (see the template at the end) as you go, not afterwards.

## Cases

### The server or API is down
- Check the VPS provider's panel and the containers (Caddy, API, public page, PostgreSQL). *Exact commands: fill in during P4-2.*
- Restart the failed container once. If it fails again, read its log and do not keep restarting.
- Staff phones keep working offline: entries wait in the phone's queue and send later (ADR-0008). Tell staff **not to clear browser data and not to sign out** until the app shows nothing waiting.

### The database will not start or looks damaged
- Stop the API so nothing writes more data.
- Keep a copy of the damaged data directory before touching it.
- Restore from backup using the drill steps below. *Backup tool and commands: chosen in P4-1.*

### The whole VPS is lost
- Create a clean machine, apply the deployment from the tagged release (ADR-0012), then restore the database and bill photos using the drill steps.
- Secrets come from the owner's password manager copy, not from the lost server.

### A backup alert fires, or a backup is late
- Treat it as an incident the same day: a late backup is a missing safety net.
- Confirm the newest backup exists, is the expected size and is recent enough to meet the 1 hour target.
- If the alert itself stopped arriving, check the outside monitor before trusting silence.

### Someone should lose access (lost phone, someone leaves)
- A president removes the member in the staff app, or calls `POST /api/v1/members/:appUserId/revoke`. It takes effect on the next request (ADR-0002).
- A lost phone may still hold **unsent entries**: they exist only on that phone (ADR-0008). Note the date of the last sync and ask the staff member to re-enter anything missing, then compare with the mosque's paper record.
- Entries on the phone are encrypted with the app PIN (ADR-0020); that is protection against casual access, not a guarantee.

### Suspected exposure of personal data
- Stop the exposure first (revoke members, take the page down, rotate the keys) and keep a record of what happened and when.
- Whether and whom you must notify depends on law and on the lawyer's review (ADR-0011, task P4-5). **This is unverified: get the lawyer's advice; do not rely on this document for the legal duty.**
- The repository is public: if a secret or personal data was committed, treat it as exposed, rotate it, and remove it from history (`node tools/checks/history-scan.mjs` finds keys, email addresses and mobile numbers).

### Sign-in does not work for anyone
- Sign-in is a Firebase service (ADR-0002). Check its status page and the project's quota before changing anything on the server. *Quota and SMS limits: unverified, checked in P4-4.*
- Staff already signed in and unlocked can keep working offline; new sign-ins wait.

### A masjid asks to be verified (the owner's job)
- The owner is whoever's verified phone numbers are in `PLATFORM_OWNER_PHONES` (comma separated, with country code, no spaces, for example `+911234567890`). Empty or unset means nobody can use the platform routes.
- **Owner phones cannot be set while test tokens are on.** The API refuses to start if `PLATFORM_OWNER_PHONES` is set together with `ALLOW_TEST_TOKENS=true`, because anyone could then pretend to be the owner. On a real server leave `ALLOW_TEST_TOKENS` unset.
- **Set `NODE_ENV=production` on the server.** If it is unset the API runs as `development`, which is only safe on your own machine. `NODE_ENV=production` is also what makes the API refuse test tokens and `FIREBASE_AUTH_EMULATOR_HOST`, so check it on every deploy, along with `FIREBASE_PROJECT_ID` and the server's Firebase Admin credentials.
- From a terminal with `DATABASE_URL` set (the API's own database user): `npm run verify:masjid -- list` shows masjids waiting; `show <id>` shows one and its documents; `approve <id>` verifies it; `reject <id> "<reason>"` rejects it with a reason the president can read. Each decision is audited as `platform-owner-cli`.
- A rejected masjid can upload again and resubmit; it then appears in the list again.
- Verification documents are personal data: use only made-up documents until the lawyer's review (rule 10).

### Try phone sign-in on your machine (Firebase Auth emulator)
- Staff-web phone sign-in is on only when the four `VITE_FIREBASE_*` settings in `.env.example` are filled in (in `apps/staff-web/.env.local`, which is not committed). With them empty, `npm run demo` and `npm run dev` keep the dev sign-in form.
- Start the emulator (needs the Firebase CLI and Java; nothing leaves your machine): `firebase emulators:start --only auth --project hmsjd-local`. It listens on `127.0.0.1:9099`.
- In `apps/staff-web/.env.local` set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_APP_ID` to any made-up text, `VITE_FIREBASE_PROJECT_ID=hmsjd-local`, and `VITE_FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9099`. Start the API with `FIREBASE_PROJECT_ID=hmsjd-local` and `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`.
- In `npm run demo` the sign-in numbers include `+910000000009`, a made-up person with no masjid: signing in with it shows "Register your masjid". A masjid registered in the demo stays pending and cannot be verified there: verifying needs the platform owner, and the API refuses owner phones while test tokens are on (ADR-0023 review item M6). The demo has no verify shortcut. To see the verified state, use the `verify:masjid` command against a real database (above).
- Registering a masjid and uploading verification documents work online only. Documents are held in memory until uploaded and are never saved on the phone or in the waiting queue.
- Open staff-web, enter a made-up Indian mobile number, and read the six-digit code from the emulator's terminal output (or `http://127.0.0.1:4000/auth` if the emulator UI is on). Firebase sign-in is kept for the browser tab only (`browserSessionPersistence`, matching the app's session storage), so closing the tab signs the person out; the offline queue stays on the phone (encrypted with the app PIN, kept for every person who used the phone, so one person's waiting items are never overwritten by another's) and sends only after that same person signs in again. Members can sign out from the Home tab (Account). The emulator URL is ignored in production builds, and the API refuses the emulator in production.

### Sign-in limits to know (staff-web)
- The app PIN belongs to the device for now: the waiting queue on the phone is one encrypted store. A second person who tries a different PIN cannot unlock it. Per-person PINs are not built yet.
- Closing the app (the tab) signs the person out (`browserSessionPersistence`; this ruling is unchanged and goes to the owner). A cold start with no internet therefore cannot sign in: signing in needs the internet. Work already saved stays on the phone and sends after the same person signs in again.
- Signing out reloads the page, so the next person starts from sign-in with nothing of the previous person in memory.

### Firebase owner steps before real sign-in (the owner's job; unverified until done)
The real Firebase project is not connected to this code yet (unverified: nothing here has been run against it). In the Firebase console, check each of these before any real person signs in:
- Authentication > Sign-in method: only **Phone** is enabled. **Google** and every other provider (email, anonymous and the rest) are disabled (ADR-0023 item 1). The code has no Google sign-in and `npm run check` fails if it appears (`google-signin`).
- **Firestore** (and Realtime Database and Storage): do not create them. If a Firestore database already exists, delete it, or set its rules to deny all (`allow read, write: if false;`). The app never uses these products (rule 12).
- Blaze plan budget alert: set a small budget alert before turning on SMS sign-in (SMS costs money; prices unverified).
- SMS region policy: allow India only, so SMS cannot be sent to other regions.
- Authorized domains: add the staff app's domain in Authentication settings, and remove any you do not use.
- Test phone numbers: add made-up test numbers with fixed codes only for trials, and remove them before real use (a leftover test number is a way in with a known code). Real numbers are never put there.
- Content Security Policy: if the host sets one, allow `www.google.com` and `www.gstatic.com` (reCAPTCHA), `identitytoolkit.googleapis.com` and `securetoken.googleapis.com` (sign-in calls), and frames from the project's `authDomain`.
- Then set the API's Firebase Admin settings (see `apps/api/.env.example`), `NODE_ENV=production` and `PLATFORM_OWNER_PHONES`, and the four `VITE_FIREBASE_*` settings for the staff-web build.

### Unknown problem
- Capture the time, the request ID and the screen. Stop changes. Check disk space, memory and the last deployment. If it began right after a deployment, roll back to the previous tag (ADR-0012: deploys are by hand from a tag, so the previous tag is the rollback).

## Restore drill
Run before the pilot and then monthly (ADR-0015 item 4). The aim is a measured number, not a pass or fail feeling. **Drafted 2026-12-30; never run.** The backup tool is chosen in P4-1 (ADR-0015 item 1), so steps 2 to 4 name what must be restored, not the command. Part B gives a laptop rehearsal with plain `pg_dump` that can be tried now.

### Part A: the real drill (needs P4-1 and P4-2)
Write the start time first, then the time at each step. Do it on a **clean machine** that holds no production data and only the secrets a real restore would have (from the password manager copy, not from the live server).

1. **Pick the restore point.** Monthly: the newest backup plus change log. Each quarter: an earlier point in time (for example "yesterday 14:30"), to prove point-in-time recovery works. Write the exact target time down.
2. **Create the roles first.** Roles live outside one database's dump. `hmsjd_api` and `hmsjd_public` must exist before the restore, or the grants and row-level-security policies cannot attach. Either restore the cluster's roles from the backup, or create just the two roles by hand with the statements at the top of `apps/api/migrations/0001_init.sql` (decide in P4-1 which one the tool supports; record it here). Do not run the migrations on the empty database and restore over it: the tables would already exist.
3. **Restore the database** to the restore point. Note the time it finished.
4. **Restore the bill photos** from the versioned store into a separate area. Check the count against the `voucher.bill_photo_ref` values (step 6, check 6).
5. **Start the API against the restored database** with `NODE_ENV=production`, then run the checks below. Run them as the API's own database user unless the check says otherwise: that user is subject to row-level security, the owner is not.
6. **Checks** (all must be true):
   1. `GET /api/v1/health` answers.
   2. **Migrations all present.** `npm run migrate` (owner connection) on the restored database prints `Database is up to date.` The `schema_migration` table came back with the data, so a migration listed as applied there but missing in the schema, or the reverse, is a failure.
   3. **No ledger gap.** As the owner role: `SELECT max(received_at) FROM ledger_entry;` is at most 1 hour before the restore target time. If the mosque was quiet, compare with `max(created_at)` of `audit_event` as well; one of them must be recent enough, and the drill record says which.
   4. **Balances agree.** For one mosque with a closed, published month: opening balance plus the sum of `ledger_entry.amount_paise` per fund up to the month end equals the `published_report.totals` for that month (newest revision). Money is integer paise; any difference of even 1 is a failure.
   5. **Append-only still holds.** As the API user, `UPDATE ledger_entry SET amount_paise = amount_paise WHERE false;` must fail with a permission error, and the same for `DELETE` on `audit_event` and `published_report`. Check with `SELECT tgname FROM pg_trigger WHERE tgname IN ('ledger_entry_append_only','published_report_append_only');` that both triggers exist. A restore that drops grants or triggers is a failed restore even if the data is there.
   6. **Bill photos.** Pick one approved voucher: its `bill_photo_ref` opens for a role allowed to read it (ADR-0021) and is refused for one that is not. Count of stored photos is not less than the count of distinct `bill_photo_ref` values.
   7. **Isolation.** With a staff token of mosque A, no row of mosque B is returned from `/funds`, `/ledger` or the Members list, and `SELECT count(*) FROM ledger_entry` as the API user with no `app.institution_id` set returns 0 (ADR-0001).
   8. **A new write works.** Record one test chanda entry in a made-up mosque and read it back, so you know the restored database accepts writes and the idempotency table still blocks a repeat of the same key.
7. **Record the result** in the table below: total time from the first step to a working API (check 1), data lost (target time minus the newest ledger or audit time found in check 3), and each check's result.
8. **Fix what the drill found** before calling it done. A drill that found nothing wrong the first time is suspicious: check that it really restored from the backup and not from a live copy (for example, stop the live database first, or restore on a machine that cannot reach it).

Pass: restored within 1 day, at most 1 hour of data lost, all eight checks true.

### Part B: laptop rehearsal (try now; proves the checks, not the backups)
This proves the checks above work and shows what a restore loses. It does **not** prove the backup tool, the 15-minute change log, encryption or the off-server storage (P4-1 and P4-2). Use only the made-up data of the local database (rule 10).
1. `docker compose up -d postgres`, `npm run migrate`, then put some made-up data in with `npm run test:pg` or the demo's API against it.
2. Take a dump: `pg_dump --format=custom --file=drill.dump "$DATABASE_URL"` (write the file outside the repository; it is not committed).
3. Create a second, empty database in the same container, create the two roles there (`hmsjd_api`, `hmsjd_public`, as in `apps/api/migrations/0001_init.sql`), then `pg_restore --no-owner --dbname=<new database> drill.dump`.
4. Run checks 2 to 5, 7 and 8 against the new database. Check 6 needs the bill photo store, so skip it and say so.
5. Try the failure on purpose once: restore **without** creating the roles first, and note what breaks. This is the lesson of step 2 in Part A.
6. Record it in the drill table with "rehearsal, laptop" as the restore point and **no** pass for the real drill.

Unverified: this rehearsal has not been run. No Docker or PostgreSQL client tools are installed on the machine where this was written, so the exact `pg_restore` messages are not known; fix the steps after the first run.

### Drill record
| Date | Restore point | Time to a working API | Data lost | Checks passed (of 8) | Problems found | By |
|---|---|---|---|---|---|---|
| (none yet) | | | | | | |

## Incident log template
| Time | What happened or was seen | What was done | Result |
|---|---|---|---|
| | | | |

After an incident write three lines: what went wrong, what fixed it, what changes so it does not repeat. Put lasting lessons in [system memory](system_memory.md) and any rule change through the ADR process.

## What this document still needs
- Commands for the real VPS, containers, backup tool and storage (P4-1, P4-2). The backup tool is not chosen.
- Alert wiring: backup late or failed, and the outside "is it up" check (ADR-0015 item 5).
- The lawyer's advice on breach notice (P4-5).
- A first real drill with measured times (P4-3 acceptance), and a first run of the laptop rehearsal (Part B) to correct the steps.
- Choose in P4-1 how the roles are restored (Part A step 2) and the point-in-time command for step 3.
