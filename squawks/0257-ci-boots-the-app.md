# Squawk 0257: ci.yml never starts the app, so boot regressions surface only at release

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
CLAUDE.md names a class of real-boot defects `npm test` cannot catch (`mkdirSync`-before-persist, classic-script scope collisions). `build.yml` has a start check, but it runs only on tag pushes and manual dispatch, so such a regression merges green and first fails at release time. Add the same start check to ci.yml after `package`. Source: maintenance report 2026-12-19, finding #19.

## Evidence
- `.github/workflows/build.yml`: start check step (release and dispatch only).
- `.github/workflows/ci.yml:34-70`: `npm ci → test → typecheck → lint → format:check → audit → package → fuse check`, with no start step.

## Corrective Action
*(written at completion)*

## Verification
The ci.yml run on the PR shows the start step passing. A deliberately broken boot on a throwaway branch (not merged) fails it. The CLAUDE.md *Release / CI* step list and `release-workflow-invariants.test.js` are updated to match.

## Sign-Off
*(written at completion)*
