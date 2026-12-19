# Squawk 0256: ci.yml checkout lacks `persist-credentials: false`

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
`build.yml`'s checkout sets `persist-credentials: false`; `ci.yml`'s does not, so the job's token stays in `.git/config` for every later step, including `npm ci` lifecycle scripts. ci.yml runs on pull requests with a read-only token, so the impact is small, but the two workflows should match. Source: maintenance report 2026-12-19, finding #16.

## Evidence
- `.github/workflows/ci.yml:25` `actions/checkout@3d3c42e… # v7.0.1` with no `persist-credentials` input.
- `test/unit/release-workflow-invariants.test.js` pins the setting for `build.yml` only.

## Corrective Action
*(written at completion)*

## Verification
Add `persist-credentials: false` and extend the invariant test to assert it for `ci.yml` (neuter-verified: removing the line fails the test).

## Sign-Off
*(written at completion)*
