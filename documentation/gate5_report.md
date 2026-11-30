# Gate 5 report: repository workflow

Purpose: what enforces the workflow, what the owner has decided, and what is not proven.
Status: 2026-11-30. **Gate 5 passed:** the owner approved it on 2026-11-30, with `main` unprotected.

## What enforces the workflow
| Control | State on 2026-11-30 |
|---|---|
| CI jobs `branch-policy` (pull requests), `checks`, `secret-scan` | Running. They report failures but cannot block a merge |
| Branch protection on `main` | **Off**, by the owner's choice ([ADR-0013](decisions/ADR-0013-branching-release.md), amendment) |
| Local push guard (`tools/hooks`) | On in the owner's current clone; it can be bypassed |
| Secret scanning and push protection | Enabled, read from the GitHub API after the first merge |
| Owner merges and deploys | Habit |

## What was run before the first push
| What | Result |
|---|---|
| New branch, history and push-guard tests against empty stand-ins | 5 of 8 failed as expected; the 3 that expect no findings or a refusal of bad names passed |
| `npm run check` | drift 0 errors, 0 warnings; evals 13 passed, 10 todo; check tests 36 passed |

The kit's three-tier branch tests were replaced by tests for this project's single-branch model ([ADR-0013](decisions/ADR-0013-branching-release.md)).

## What ran on GitHub
| What | Result |
|---|---|
| [Pull request 1](https://github.com/eddy7896/HMSJD/pull/1) | `branch-policy`, `checks` and `secret-scan` passed. A `GitGuardian Security Checks` entry also passed; it comes from an app that this repository's files do not configure |
| Merge of pull request 1 by the owner (`9b7d9d5`) | The `ci` run on `main` passed |
| [Pull request 2](https://github.com/eddy7896/HMSJD/pull/2) | The same four entries passed before the merge |
| Merge of pull request 2 by the owner (`b8164f8`) | The `ci` run on `main` passed |

After that merge the owner reported protecting `main`, but the GitHub API showed no branch protection rule and no ruleset. The owner then chose to leave it off for now. Without it, a failing pull request can still be merged, and `main` can be pushed to directly or force-pushed.

## Owner actions (GitHub settings; the agent does not change these)
- **Later, if wanted:** in repository **Settings**, under **Branches** or **Rules**, protect `main`: require a pull request with 0 required approvals; require the status checks `branch-policy`, `checks` and `secret-scan` on an up-to-date branch; block force pushes, deletion and, if offered, bypassing.
- **Recommended:** in your account's **Emails** settings, keep your email address private and block pushes that expose it, so merge commits keep passing `secret-scan`. Whether this is set is unverified.

Environments, production secrets and dependency update alerts wait until there is code to deploy.

## Not proven
Branch protection (off); the weekly job (no run was listed on 2026-11-30); that the patterns catch every secret or personal detail.
