# Environment

Purpose: tools, local running and secret handling.
Status: versions checked 2026-11-30. No local stack exists yet.

## Tools on the owner's machine (macOS)
| Tool | Version found | Checked | Note |
|---|---|---|---|
| Node | 26.13.1 | 2026-11-30 | Installed with nvm; the shell default is still 20.20.2, so run `nvm use` |
| pnpm | 12.18.0 | 2026-11-30 | Installed globally under Node 26.13.1; npm warned that it did not run pnpm's install scripts, and `pnpm install` worked |
| Biome | 2.6.8 | 2026-11-30 | Development dependency, from the lockfile |
| Flutter / Dart | 3.47.5 / 3.13.4 | 2026-11-28 | Paths rechecked 2026-11-30 |
| Docker | 29.9.3 | 2026-11-28 | Whether the daemon runs: unverified |
| Git | 2.54.0 | 2026-11-28 | |
| Java | no runtime found | 2026-11-28 | Android build needs: unverified |
| `psql` | not found | 2026-11-28 | PostgreSQL will run in Docker |

## Running, ports and variables
Not defined yet; task P0-5 creates the local stack and `.env.example`. Planned secret values: database passwords, Firebase service credentials, storage keys, backup encryption key. Names will be listed here once they exist. Values never appear in documents.

### Firebase sign-in (API)
| Variable | Meaning |
|---|---|
| `FIREBASE_PROJECT_ID` | Firebase project whose ID tokens the API accepts (revocation checked). Required in production; the API exits at start-up without it. Not a secret. |
| `FIREBASE_AUTH_EMULATOR_HOST` | Local Auth emulator, like `127.0.0.1:9099`. Development only; production refuses it. |

The API uses `firebase-admin` only to verify ID tokens (ADR-0023): no Firestore, no Google provider, and no service-account key file or key value in the repository, environment files or logs. Where credentials are needed on a server, use the host's application default credentials.

## Where real secrets are kept
On the production server with restricted permissions and in the owner's password manager ([ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md)). No production server is set up yet.

## Git setup in this clone
Commit identity is set for this repository only, using the GitHub no-reply address. The push guard is on through `core.hooksPath`.

## Known local traps
A non-interactive shell did not find Node, pnpm, Flutter, Dart, Docker or `gh` on 2026-11-30. An interactive `zsh` found the first five; `gh` is at `/opt/homebrew/bin/gh`.
