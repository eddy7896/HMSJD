# Environment

Purpose: tools, local running and secret handling.
Status: versions checked 2026-11-30. No local stack exists yet.

## Tools on the owner's machine (macOS)
| Tool | Version found | Checked | Note |
|---|---|---|---|
| Node | 20.20.2 | 2026-11-30 | Design asks for Node 26; installing it is task P0-1 |
| pnpm | 12.18.0 | 2026-11-30 | |
| Flutter / Dart | 3.47.5 / 3.13.4 | 2026-11-28 | Paths rechecked 2026-11-30 |
| Docker | 29.9.3 | 2026-11-28 | Whether the daemon runs: unverified |
| Git | 2.54.0 | 2026-11-28 | |
| Java | no runtime found | 2026-11-28 | Android build needs: unverified |
| `psql` | not found | 2026-11-28 | PostgreSQL will run in Docker |

## Running, ports and variables
Not defined yet; task P0-5 creates the local stack and `.env.example`. Planned secret values: database passwords, Firebase service credentials, storage keys, backup encryption key. Names will be listed here once they exist. Values never appear in documents.

## Where real secrets are kept
On the production server with restricted permissions and in the owner's password manager ([ADR-0012](decisions/ADR-0012-secrets-environments-deployment.md)). No production server is set up yet.

## Git setup in this clone
Commit identity is set for this repository only, using the GitHub no-reply address. The push guard is on through `core.hooksPath`.

## Known local traps
A non-interactive shell did not find Node, pnpm, Flutter, Dart, Docker or `gh` on 2026-11-30. An interactive `zsh` found the first five; `gh` is at `/opt/homebrew/bin/gh`.
