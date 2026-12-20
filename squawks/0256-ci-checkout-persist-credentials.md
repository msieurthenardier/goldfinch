# Squawk 0256: ci.yml checkout lacks `persist-credentials: false`

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
`build.yml`'s checkout sets `persist-credentials: false`; `ci.yml`'s does not, so the job's token stays in `.git/config` for every later step, including `npm ci` lifecycle scripts. ci.yml runs on pull requests with a read-only token, so the impact is small, but the two workflows should match. Source: maintenance report 2026-12-19, finding #16.

## Evidence
- `.github/workflows/ci.yml:25` `actions/checkout@3d3c42e… # v7.0.1` with no `persist-credentials` input.
- `test/unit/release-workflow-invariants.test.js` pins the setting for `build.yml` only.

## Corrective Action
Added `with: persist-credentials: false` to the `actions/checkout` step in `.github/workflows/ci.yml`. No later ci.yml step uses git credentials (no `git` command, push, fetch or token reference). Extended `test/unit/release-workflow-invariants.test.js` so the existing checkout/persist-credentials test now loops over both `build.yml` and `ci.yml` using the same `jobsOf`/step-scan parse.

## Verification
Neuter-verified: with the ci.yml line removed the test failed (`ci.yml build-check: checkout without persist-credentials: false`); restored, it passes.

Original plan: add `persist-credentials: false` and extend the invariant test to assert it for `ci.yml` (neuter-verified: removing the line fails the test).

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: `persist-credentials: false` on ci.yml's checkout; the invariant covers both workflows; independently neuter-checked. Gates: `npm test` 8071 pass, 0 fail; typecheck, lint and `format:check` clean; `npm audit --audit-level=high` exit 0
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-b`
