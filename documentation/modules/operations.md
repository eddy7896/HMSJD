# Module: Operations

Purpose: the plan for operations.
Status: plan; incident runbook and restore drill procedure drafted in [runbook.md](../runbook.md), unverified and never run (drill made concrete 2026-12-30).

## What the owner asked for
Run, back up and restore production.

## Rules that bind it
ADR-0012, ADR-0015; G8, G12

## Workflow
Deploy by hand from a tag; ship changes off the server; alert; drill restores monthly.

## Data
Backups, logs

## Screens
None

## Tasks
P4-1, P4-2, P4-3

## Evals to write first
E-OPS

## Not in scope
Automatic deployment

## Dependencies
AWS account, domain, VPS access

## Open decisions
Backup tool, chosen in P4-1 after checking its documentation
