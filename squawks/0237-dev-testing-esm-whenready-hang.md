# Squawk 0237: Record that top-level `await app.whenReady()` hangs in an ESM Electron main (45.4.1)

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-06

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

Added a short subsection, "Writing an ES-module Electron main script", at the end of `docs/dev-testing.md`: the symptom, the `.then` workaround, "measured on Electron 45.4.1", and "re-check at the next Electron bump".

## Verification

Reproduced on Electron 45.4.1 with a throwaway `.mjs` (`import { app } from 'electron'; await app.whenReady(); ...`) run under `timeout 20` with a scratch `XDG_CONFIG_HOME` and `--no-sandbox`: no `ready` output, killed by the timeout (exit 124). Control with `app.whenReady().then(...)`: printed `ready`, exit 0. Gates run on the staged tree.

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-06 turnaround)
**Verdict**: confirmed, no issues. The subsection is appended at the end of `docs/dev-testing.md`, with nothing else changed. The Developer reproduced the hang (exit 124 under `timeout 20`) against a `.then` control that exited 0. Gates at review: `npm test` 7,587 tests (0 fail); typecheck, lint and format:check clean on the staged tree.
**Commit**: the `squawk: turnaround 2026-12-06` commit on `squawk/turnaround-2026-12-06`

## Disposition

**Completed** in the 2026-12-06 turnaround.
