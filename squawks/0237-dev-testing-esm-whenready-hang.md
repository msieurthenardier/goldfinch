# Squawk 0237: Record that top-level `await app.whenReady()` hangs in an ESM Electron main (45.4.1)

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: —

## Report

An ES-module Electron main script that does a top-level `await app.whenReady()` hangs on Electron 45.4.1: `ready`
never resolves the await. Mission 25 Flight 2 hit this writing `scripts/tls-posture-probe.mjs` and switched to a
`.then` chain. The fact is recorded only in that script's comment and the flight log. The next person writing an
Electron main script would rediscover it.

## Evidence

- `scripts/tls-posture-probe.mjs`: the `.then` chain and its comment.
- Flight 2 flight log, `### record-and-standing-check`.
- `docs/dev-testing.md` has no mention of it.

Expected fix:
- Add one line to `docs/dev-testing.md` (for example under *Debug flags* or a short note near *Test layers*): the
  symptom, the `.then` workaround, "measured on Electron 45.4.1", and "re-check at the next Electron bump".
- Doc only. Verified by reading.

## Corrective Action

## Verification

## Sign-Off

## Disposition

**Open**: logged from the Mission 25 Flight 2 debrief (`missions/25-post-quantum-readiness/flights/02-measure-browser-pq-posture/flight-debrief.md`, Action Items). Pick up at the next turnaround.
