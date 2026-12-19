# Squawk 0270: Sweep about 35 remote and 18 local squash-landed branches

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
About 35 remote and 18 local branches whose PRs were squash-merged are still present, including `origin/mission/23-debrief` (flagged 2026-11-18). `git branch --merged` cannot see squash merges, so each one needs checking: its PR is merged (`gh pr list --state merged --head <branch>`) and it holds no commit absent from `main`'s squash. Deleting remote branches is outward-facing: list them for the operator and delete only after their approval. The repository setting "automatically delete head branches" (an operator ruling) prevents recurrence. Source: maintenance report 2026-12-19, finding #62.

## Evidence
- `git branch -r` vs merged PRs (tool pass, CAT7-1).

## Corrective Action
*(written at completion)*

## Verification
The operator-approved list is deleted. `git branch -r` shows only open-PR and long-lived branches. This squawk records the list.

## Sign-Off
*(written at completion)*
