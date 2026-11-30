# ADR-0013: Branches, pull requests and release

- **Status:** Accepted (2026-11-30, owner, Gate 2)
- **Plan / module:** Gate 5
- **Builds on:** none
- **Origin:** Decided by the owner (always branches and pull requests; private repository; Free plan)

## Context
GitHub's documentation, checked 2026-11-28, gives [protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) on the Free plan to public repositories only. On 2026-11-28 `eddy7896/HMSJD` was empty and **public**; the owner agreed it should be private.

## Decision
1. `main` is releasable. Every change arrives by a short-lived branch and a pull request.
2. CI runs the checks on each pull request. The owner merges, only when they pass.
3. A local pre-push hook blocks direct pushes to `main`. Creating the empty repository's first `main` commit is the one exception.
4. Releases are tags on `main`.
5. Nothing is pushed until the repository is confirmed private.

## Alternatives considered
- **Public repository or GitHub Pro:** either would let GitHub enforce the rules. The owner may switch later.

## Consequences
- GitHub cannot block a bad merge or direct push. The hook can be bypassed. This is an accepted limit.
- Free-plan limits on CI minutes for private repositories are unverified.

## Enforcement
| Rule | Check |
|---|---|
| Branch names and targets | CI branch-policy check |
| No direct push to `main` | Local hook, bypassable |

## Open decisions
None.

## Status of the work
Not built.

## Amendment (2026-11-30): the repository stays public
Decided by the owner at Gate 3 ("keep repo public"). It replaces the private-repository choice and decision 5.

1. `eddy7896/HMSJD` stays public. Everything committed, including these documents and the security design, can be read by anyone.
2. Before the first push, and in CI afterwards, files are checked for secrets and personal data. Git history cannot be reliably taken back once public.
3. GitHub branch protection for `main` is switched on at Gate 5: GitHub's documentation (checked 2026-11-28) offers it for public repositories on the Free plan. The settings are unverified until switched on and tried. The local hook stays.
4. The Project Hub stays a private page.

Consequences: GitHub can enforce the rules. Attackers can read the design, so security must not depend on secrecy. No licence file exists; which licence to use, if any, is the owner's choice (legal effect unverified). The server's provider and location are readable in the documents.

## Amendment (2026-11-30): how the checks apply (proposed by the assistant; merging the first pull request approves it)
1. A `feat`, `fix` or `chore` branch for one app may not change another app's folder; a `shared` branch may not change any app's folder. Lockfiles are exempt. `hotfix` branches are unrestricted.
2. CI jobs `branch-policy`, `checks` and `secret-scan` are the required checks. `secret-scan` reads every commit, including authors.
3. With one person, the branch rule asks for a pull request but no approving review, because an author cannot approve their own pull request.

## Amendment, 2026-11-30: no branch protection for now
The owner decided to leave `main` unprotected for now. Decision 3's GitHub protection is deferred. The branch model still applies, enforced by CI and habit, not by GitHub, with the local hook where it is turned on.
