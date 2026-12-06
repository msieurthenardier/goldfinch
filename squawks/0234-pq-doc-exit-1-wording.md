# Squawk 0234: `docs/post-quantum.md` says probe exit 1 means only "a classical group"

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: —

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

## Verification

## Sign-Off

## Disposition

**Open**: logged from the Mission 25 Flight 2 debrief (`missions/25-post-quantum-readiness/flights/02-measure-browser-pq-posture/flight-debrief.md`, Action Items). Pick up at the next turnaround.
