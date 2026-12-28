# Runbook: incidents and restore drills

Purpose: what the owner does when something breaks, and how a restore is practised.
Status: draft written 2026-12-11 for task P4-3. **Nothing here has been run.** There is no server, backup tool or storage account yet, so every step that names one is a placeholder to fill in during P4-1 and P4-2. Rules: [ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md), [ADR-0015](decisions/ADR-0015-operations-backups.md), [ADR-0011](decisions/ADR-0011-privacy-data-protection.md), [ADR-0008](decisions/ADR-0008-offline-sync.md).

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
Run before the pilot and then monthly (ADR-0015 item 4). The aim is a measured number, not a pass or fail feeling.

1. **Pick the point to restore to** (the latest backup, then once a quarter an earlier one).
2. **Prepare a clean machine** with no access to production secrets except those the real restore would use.
3. **Restore the database** from backup and its change log. Record the start time.
4. **Restore the bill photos** from the versioned store into a separate area.
5. **Start the API against the restored data** and check:
   - `GET /api/v1/health` answers.
   - A known mosque's fund balances match the last published monthly totals.
   - The ledger has no gap: the newest entry is no more than 1 hour older than the moment the restore point was meant to cover.
   - A known bill photo opens for a role that may read it, and does not open for one that may not.
   - Another mosque's data is not visible from the first mosque's account (isolation, ADR-0001).
6. **Record the result** in the table below: total time from start to a working API, and how much data was lost.
7. **Fix what the drill found** before calling it done. A drill that found nothing wrong the first time is suspicious: check that it really restored from the backup and not from a live copy.

Pass: restored within 1 day, at most 1 hour of data lost, all checks above true.

### Drill record
| Date | Restore point | Time to a working API | Data lost | Checks passed | Problems found | By |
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
- A first real drill with measured times (P4-3 acceptance).
