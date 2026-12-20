# Squawk 0255: setup-node v7.1.0 → v7.2.0, pinned to its commit SHA (Dependabot #326)

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Dependabot PR #326 (actions/setup-node 7.2.0) has been open since 2026-12-11. Dependabot proposes mutable tags; CLAUDE.md *Release / CI* requires resolving the release's commit SHA and pinning to it with a `# v7.2.0` comment, in both workflows. Source: maintenance report 2026-12-19, finding #13.

## Evidence
- `.github/workflows/ci.yml:28` `actions/setup-node@949feb2… # v7.1.0`; same pin in `.github/workflows/build.yml` (~292).
- `.github/dependabot.yml` carries the re-pin note.

## Corrective Action
Resolved `gh api repos/actions/setup-node/git/ref/tags/v7.2.0` -> object type `commit` (lightweight tag, no dereference needed): `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`. Cross-checked against `gh pr diff 326`, which shows the same SHA with `# v7.2.0`. Replaced `949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0` with `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0` at `.github/workflows/ci.yml:28` and `.github/workflows/build.yml:292` (2 occurrences before, 2 after; no other pins). `.github/dependabot.yml` re-pin note is generic and needs no change. No test pins the setup-node SHA.

## Verification
`test/unit/release-workflow-invariants.test.js` stays green; the PR's `ci.yml` run is green; close #326 in favour of the SHA-pinned change.

Gates on the staged tree: see the developer report (test, typecheck, lint, format:check). The PR's `ci.yml` run and closing #326 happen after the Flight Director opens the PR.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: SHA `8fccf151…` independently matches `gh api` for v7.2.0, pinned with `# v7.2.0` in both workflows, and no mutable tag. Gates: `npm test` 8071 pass, 0 fail; typecheck, lint and `format:check` clean; `npm audit --audit-level=high` exit 0
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-b`
