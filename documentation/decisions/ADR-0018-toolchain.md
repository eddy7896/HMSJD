# ADR-0018: Toolchain: pnpm workspace and Biome

- **Status:** Accepted (2026-11-30, owner, task P0-1 plan)
- **Plan / module:** Phase 0, task P0-1
- **Builds on:** ADR-0004
- **Origin:** Biome and the plan chosen by the owner; versions and settings proposed by the assistant

## Context
ADR-0004 asks for Node 26 LTS but names no package manager, formatter or linter. Checked on 2026-11-30: Node 26.13.1 is the latest long-term support release; the latest TypeScript in the npm registry is 7.0.2, while the latest `typescript-eslint` supports TypeScript below 6.1.0.

## Decision
1. Node 26.13.1, named in `.nvmrc` and both CI workflows. `package.json` accepts later Node 26 releases.
2. pnpm 12.18.0, pinned in `package.json`, with a workspace over `apps/*` and `packages/*`. CI installs from the lockfile.
3. Biome 2.6.8, pinned exactly, formats and lints `apps` and `packages`: 2 spaces, single quotes, 120 columns, recommended rules.
4. The existing check scripts in `tools` and `evals` are not reformatted or linted.
5. `npm run` stays the way to call named scripts.

## Alternatives considered
- **ESLint and Prettier:** many plugins, but two tools, and TypeScript would have to stay below 6.1.0 for typed linting.
- **Prettier only:** no linting.

## Consequences
- Biome's rules differ from ESLint's. Its coverage of Next.js rules is unverified and is checked when `apps/public-web` is built.
- Biome does not read Dart. The Flutter app needs its own tools.
- Until `apps` or `packages` hold code, format and lint check almost nothing on the real repository. Tests prove both commands fail on bad code.

## Enforcement
| Rule | Check |
|---|---|
| Node and pnpm versions agree; CI installs from the lockfile | E-TOOL |
| Code is formatted and passes lint | `npm run format:check` and `npm run lint`, in `npm run check` |

## Open decisions
None.

## Status of the work
Configured. No app code exists.
