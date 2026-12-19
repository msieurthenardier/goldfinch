# Squawk 0255: setup-node v7.1.0 → v7.2.0, pinned to its commit SHA (Dependabot #326)

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
Dependabot PR #326 (actions/setup-node 7.2.0) has been open since 2026-12-11. Dependabot proposes mutable tags; CLAUDE.md *Release / CI* requires resolving the release's commit SHA and pinning to it with a `# v7.2.0` comment, in both workflows. Source: maintenance report 2026-12-19, finding #13.

## Evidence
- `.github/workflows/ci.yml:28` `actions/setup-node@949feb2… # v7.1.0`; same pin in `.github/workflows/build.yml` (~292).
- `.github/dependabot.yml` carries the re-pin note.

## Corrective Action
*(written at completion)*

## Verification
`test/unit/release-workflow-invariants.test.js` stays green; the PR's `ci.yml` run is green; close #326 in favour of the SHA-pinned change.

## Sign-Off
*(written at completion)*
