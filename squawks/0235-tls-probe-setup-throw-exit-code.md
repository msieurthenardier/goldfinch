# Squawk 0235: The TLS posture probe's setup can throw with a non-contract exit code

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-06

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

Chose the `try`/`catch` over an early `uncaughtException` handler: it is scoped to exactly the three setup calls, leaves
no process-wide hook behind, and needs no reasoning about which other throws it would swallow. The sweep, `mkdtempSync`
and `app.setPath` now sit in one `try`; the `catch` prints one stderr line and runs `app.exit(2); process.exit(2)`.
`userData` is `let ... = null`, and `removeUserData()` returns at once while it is null (`finish()` is only reachable
after setup, but the guard keeps it safe). The `.then` chain is unchanged (no top-level await, squawk 0237). Pin: a
wrap-insensitive source scan in `test/unit/tls-trace.test.js` requiring the three calls inside a `try` whose `catch`
holds `app.exit(2); process.exit(2)`.

## Verification

- Neuter check: replacing the `try {` with `if (true) {` turns the new test red (1 fail); restored, green.
- Live: `TMPDIR=<scratch>/missing npm run tls-posture` printed `probe setup error: ENOENT ...` and exited 2.
- Happy path: `npm run tls-posture` ran end to end through the chain (exit code follows the endpoint results; see
  the gates run below).

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-06 turnaround)
**Verdict**: confirmed, no issues. The sweep, `mkdtempSync` and `setPath` sit in one try whose catch exits 2; `removeUserData()` returns early on `null`; the `.then` chain is untouched. The source-scan regex is wrap-insensitive and fails when the try is neutered. Gates at review: `npm test` 7,587 tests (0 fail); typecheck, lint and format:check clean on the staged tree.
**Commit**: the `squawk: turnaround 2026-12-06` commit on `squawk/turnaround-2026-12-06`

## Disposition

**Completed** in the 2026-12-06 turnaround.
