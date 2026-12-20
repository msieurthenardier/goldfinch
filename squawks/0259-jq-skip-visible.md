# Squawk 0259: Make the `jq`-missing skip reason visible in the test summary

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20 (closed as won't-fix, no change)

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
None: **closed as won't-fix** by operator ruling, 2026-12-20. The skip already carries its reason (`jq not installed`) on its own TAP line, and putting it in the run summary would need a change to the `test` script or a custom reporter, which is not worth it for one conditional skip. On a host without `jq`, `npm test 2>&1 | grep SKIP` shows the reason.

## Verification
Not applicable: closed as won't-fix with no change. As originally planned, this section asked for the skip reason to be printed in the final summary of `npm test`. That plan was dropped, and the Escalation section above gives the reason.

## Sign-Off
No code change, so there is nothing to review. Closed by operator ruling (won't-fix), 2026-12-20, and recorded by the Flight Director.
