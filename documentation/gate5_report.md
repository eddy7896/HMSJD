# Gate 5 report: repository workflow

Purpose: what enforces the workflow, what the owner must switch on, and what is not proven.
Status: 2026-11-30, first pull request being opened.

## What was run before the first push
| What | Result |
|---|---|
| New branch, history and push-guard tests against empty stand-ins | 5 of 8 failed as expected; the 3 that expect no findings or a refusal of bad names passed |
| `npm run check` | drift 0 errors, 0 warnings; evals 13 passed, 10 todo; check tests 36 passed |

The kit's three-tier branch tests were replaced by tests for this project's single-branch model ([ADR-0013](decisions/ADR-0013-branching-release.md)).

## Owner actions (GitHub settings; the agent does not change these)
In repository **Settings**:
1. **Branches** (or **Rules**): protect `main`. Require a pull request, with 0 required approvals. Require the status checks `branch-policy`, `checks` and `secret-scan`, and require the branch to be up to date. Block force pushes and deletion. Do not allow bypassing, if offered.
2. **Code security:** turn on secret scanning and push protection where offered.
3. Your account's **Emails** settings: keep your email address private and block pushes that expose it, so merge commits pass `secret-scan`.

Whether each setting is available is unverified until you see it. Until step 1 is on, the rules are enforced by CI and habit, not by GitHub.

Environments, production secrets and dependency update alerts wait until there is code to deploy.

## Not proven
Branch protection; the weekly job (it has not run); that the patterns catch every secret or personal detail.
