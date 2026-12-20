# Squawk 0254: Take Dependabot #335 (five dev minor/patch updates)

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Dependabot PR #335 (dev-minor-patch group, five updates) has been open since mid-December. Dev-only, but it is the audit gate's input. Source: maintenance report 2026-12-19, finding #24.

## Evidence
- `gh pr list --state open`: #335.
- #335 was superseded by Dependabot PR #341 (same dev-minor-patch group, four updates: `@types/node` 26.6.11 -> 26.6.12, `eslint` 10.16.0 -> 10.17.0, `eslint-config-prettier` 10.1.9 -> 10.2.0, `prettier` 3.10.1 -> 3.10.3); the #341 set is taken.

## Corrective Action
Applied the four #341 updates locally with `npm install -D`, keeping the caret ranges already in `package.json`. `package-lock.json` changed only for those four packages and eslint's own transitives (`eslint-scope` 9.1.2 -> 9.1.3, `@types/estree` 1.0.9 -> 1.0.11, `esrecurse` and `@types/esrecurse` dropped). `npm run format` under Prettier 3.10.3 reformatted no tracked file, so no reformat commit and no `.git-blame-ignore-revs` entry is needed. ESLint 10.17.0 reported no new findings; no source edits.

## Verification
Rebase or re-create on `main`; `npm ci`, `npm test`, `typecheck`, `lint`, `format:check`, `npm audit --audit-level=high` all green; `package-lock.json` change limited to the group.

Run on the staged tree: `npm test` 8076 tests, 8071 pass, 0 fail (rest skipped); `typecheck`, `lint`, `format:check` clean (seam-contract line budgets pass); `npm audit --audit-level=high` exits clean (11 moderate only).

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: the four #341 updates, with carets kept; the lockfile delta is these four plus eslint's own transitives; Prettier reformatted nothing. Gates: `npm test` 8071 pass, 0 fail; typecheck, lint and `format:check` clean; `npm audit --audit-level=high` exit 0
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-b`
