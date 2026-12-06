# Squawk 0236: `docs/post-quantum.md`'s packaged-build row omits that the read ran with `--no-sandbox`

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: —

## Report

The packaged-build row in `docs/post-quantum.md` records the operator's `kex=X25519MLKEM768` read on an
`npm run pack` build. On a dev host the unpacked build must run with `--no-sandbox` (it has no setuid helper), and it
did. So the sandboxed shipping configuration was not read, and Windows and macOS were not read at all. The row should
say both. The TLS risk is low, because the network service is its own process either way, but the doc should not
imply more than was measured. Flight 2's DD4 claimed the packaged read would cover the sandbox difference; it could
not.

## Evidence

- `docs/post-quantum.md`, *TLS key exchange* table: "Packaged build (`npm run pack`, Linux, scratch profile), both
  trace hosts".
- Flight 2 flight log, leg 3 entry: launched "`--no-sandbox`, Wayland per `decideOzonePlatform`".
- `docs/dev-testing.md` *Packaged build on a dev host*: "`--no-sandbox` (the unpacked build has no setuid sandbox
  helper)".

Expected fix:
- Add "unsandboxed (`--no-sandbox`, required for an unpacked build on a dev host)" to the row.
- Add one sentence that sandboxed, Windows and macOS packaged builds were not read.

No code change.

## Corrective Action

## Verification

## Sign-Off

## Disposition

**Open**: logged from the Mission 25 Flight 2 debrief (`missions/25-post-quantum-readiness/flights/02-measure-browser-pq-posture/flight-debrief.md`, Action Items). Pick up at the next turnaround.
