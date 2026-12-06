# Squawk 0235: The TLS posture probe's setup can throw with a non-contract exit code

**Status**: open
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: —

## Report

`scripts/tls-posture-probe.mjs` promises exit 2 when it can't measure. Its scratch-profile setup runs at module top
level, before the `.then` chain that routes every later failure to `finish(2)`. If the OS temp directory can't be
read, or `mkdtemp` fails, the script dies with Node's own uncaught-exception code instead of 2. A caller testing for
2 would then misread a broken probe. Found by the Flight 2 flight-end Reviewer (note 2), and confirmed by the debrief
Developer.

## Evidence

- `scripts/tls-posture-probe.mjs` top level: `for (const name of fs.readdirSync(os.tmpdir()))` (sweep),
  `const userData = fs.mkdtempSync(...)`, `app.setPath('userData', userData)`. All three run before
  `app.whenReady().then(...)`.
- Every failure inside the chain ends in `finish(2)` (Reviewer-verified).

Expected fix:
- Wrap the setup in `try`/`catch` that prints one line and exits 2 (`app.exit(2); process.exit(2)`).
- Or install `process.on('uncaughtException')` → exit 2 before the setup.
- Add a unit-level pin, for example a source scan that the setup sits inside the guard, or move the setup decision
  into `scripts/lib/` and test it.

Leave the `.then` chain as it is: top-level `await app.whenReady()` hangs on Electron 45.4.1 (squawk 0237).

## Corrective Action

## Verification

## Sign-Off

## Disposition

**Open**: logged from the Mission 25 Flight 2 debrief (`missions/25-post-quantum-readiness/flights/02-measure-browser-pq-posture/flight-debrief.md`, Action Items). Pick up at the next turnaround.
