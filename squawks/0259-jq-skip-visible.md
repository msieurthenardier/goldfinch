# Squawk 0259: Make the `jq`-missing skip reason visible in the test summary

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
On a host without `jq`, one release-workflow test is skipped. The reason appears only in raw TAP; the summary shows a bare "skipped 1", which reads like a silent gap. This was carried through the sortie 10, 11 and 12 debriefs. Source: maintenance report 2026-12-19, finding #25.

## Evidence
- `test/unit/release-workflow-invariants.test.js:729-734`: `HAS_JQ` and the conditional test name "(when jq is installed)".

## Corrective Action
*(written at completion)*

## Verification
`npm test` on a host without `jq` (e.g. `PATH` without it) prints the skip reason in the final summary lines; with `jq` present the test runs and passes.

## Sign-Off
*(written at completion)*
