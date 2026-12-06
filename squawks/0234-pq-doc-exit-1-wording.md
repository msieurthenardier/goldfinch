# Squawk 0234: `docs/post-quantum.md` says probe exit 1 means only "a classical group"

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-06

## Report

The `npm run tls-posture` exit-code line in `docs/post-quantum.md` reads "1: a classical group". The probe also exits 1
when a trace response has no `kex=` line. That is deliberate: an unmeasured endpoint is not proven hybrid. The doc
should say so. Found by the Flight 2 flight-end Reviewer (note 3).

## Evidence

- `docs/post-quantum.md`, the probe section: "Exit 0: every endpoint negotiated an ML-KEM hybrid. 1: a classical group.
  2: a fetch failed".
- `scripts/lib/tls-trace.mjs` `probeExitCode`: an ok result with `kex` null fails `isPqHybrid`, giving 1.
- `test/unit/tls-trace.test.js` pins that case.

Expected fix: change the exit-1 description to "a classical group, or no `kex=` line in the response". No code
change. Verified by reading.

## Corrective Action

In `docs/post-quantum.md`, the probe section's exit-1 description now reads "1: a classical group, or no `kex=` line in the response." The wording matches `probeExitCode` and `isPqHybrid` in `scripts/lib/tls-trace.mjs`: exit 1 whenever any ok result's `kex` is not a string containing `MLKEM`, which includes a null `kex`. Doc only.

## Verification

Checked the wording against `probeExitCode` and `isPqHybrid`. Gates on the staged tree: `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` (results in the report).

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-06 turnaround)
**Verdict**: confirmed, no issues. The exit-1 wording matches `probeExitCode` / `isPqHybrid` (a null `kex` exits 1). Gates at review: `npm test` 7,587 tests (0 fail); typecheck, lint and format:check clean on the staged tree.
**Commit**: the `squawk: turnaround 2026-12-06` commit on `squawk/turnaround-2026-12-06`

## Disposition

**Completed** in the 2026-12-06 turnaround.
