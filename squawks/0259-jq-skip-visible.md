# Squawk 0259: Make the `jq`-missing skip reason visible in the test summary

**Status**: escalated
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
On a host without `jq`, one release-workflow test is skipped. The reason appears only in raw TAP; the summary shows a bare "skipped 1", which reads like a silent gap. This was carried through the sortie 10, 11 and 12 debriefs. Source: maintenance report 2026-12-19, finding #25.

## Evidence
- `test/unit/release-workflow-invariants.test.js:729-734`: `HAS_JQ` and the conditional test name "(when jq is installed)".

## Escalation (2026-12-20)
Escalated during the 2026-12-20 batch turnaround. **Failed criterion 2 (no design decisions)**, and with it criterion 3, since `npm test`'s runner setup is shared by CI.

The skip already carries a reason: `{ skip: HAS_JQ ? false : 'jq not installed' }`. It is printed only on that test's own TAP line, about 28,700 lines into a 49,000-line run. Node's final counts block has no room for skip reasons. A clearer skip string, a file-level `console.error` or `t.diagnostic` all land mid-stream, because test files run concurrently (checked on node 22.22.0).

Getting the reason into the tail of the output needs one of:
- a custom reporter;
- a `--test-reporter` flag;
- a wrapper around `node --test` in `package.json`.

Each changes the `test` script, so this is an operator decision. The options are:
1. a small wrapper or reporter that lists skip reasons at the end (a sortie-sized change, because it touches the `test` script);
2. a clearer skip string and test name, so that `grep SKIP` shows the reason, leaving the bare "skipped 1" in the counts;
3. close it as won't-fix, since the reason is already in the TAP output.

The Developer's edits were reverted. No partial change remains.

## Corrective Action
*(not completed: escalated, see above)*

## Verification
`npm test` on a host without `jq` (e.g. `PATH` without it) prints the skip reason in the final summary lines; with `jq` present the test runs and passes.

## Sign-Off
*(written at completion)*
