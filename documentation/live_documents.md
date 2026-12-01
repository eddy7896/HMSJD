# Live documents

Purpose: which documents change as work happens.
Status: written 2026-11-30. The Project Hub is published.

| Document | Updated by | When |
|---|---|---|
| [implementation_plan.md](implementation_plan.md) and phase files | Agent | Task done, plan change |
| Current reality in `AGENTS.md` | Agent | Gate passed, new thing exists |
| [environment.md](environment.md) | Agent | Tool or command change |
| [glossary.md](glossary.md) | Agent | New term |
| [system_memory.md](system_memory.md) | Agent | Decision, lesson, gate |
| [modules](modules/README.md) | Agent | Module status change |
| [Design system](design-system/design-system.md) and its hub copy | Agent proposes, owner approves | Design change |
| [Code rules](code_rules.md) | Agent proposes, owner approves | Rule, tool or check change |
| ADRs | Agent after the owner decides | Decision change (amendment or new ADR) |
| Project Hub (private claude.ai page; data in `documentation/hub/data`) | Agent | End of every task |

Hub address: https://claude.ai/artifact/5nNJHV1bWTR1SVAQbg4CGi (private; only the owner can open or write it unless they share it). The page is `documentation/hub/index.html`.

## Hub refresh routine
1. Update the task in `documentation/hub/data/plan.json`, matching the plan tables, then write `plan/tasks` to the page's database.
2. Re-read git and GitHub; update `git.json` and `hub/git` with the date read.
3. Update screens, flows and glossary when they change (`hub/screens`, `hub/flows`, `hub/glossary`). After a design change, copy the design system to `documentation/hub/design/`, update `hub/design` from `design.json`, and republish the page with the changed design files.
4. Read `reviews`, act on requested changes and record the resolution.
5. Say what changed on the hub.
