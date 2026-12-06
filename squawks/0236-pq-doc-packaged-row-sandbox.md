# Squawk 0236: `docs/post-quantum.md`'s packaged-build row omits that the read ran with `--no-sandbox`

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-06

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

In `docs/post-quantum.md`'s *TLS key exchange* table, the packaged-build row now says the read was unsandboxed (`--no-sandbox`, required for an unpacked build on a dev host). One sentence after the table says sandboxed, Windows and macOS packaged builds were not read. The claims were checked against the flight log (leg 3 launch line, `--no-sandbox`) and `docs/dev-testing.md` *Packaged build on a dev host*. Nothing else in the doc changed, including squawk 0234's exit-code wording. Doc only.

## Verification

On the staged tree: `npm test` (7587 tests, 0 fail), `npm run typecheck`, `npm run lint` and `npm run format:check` all pass.

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-06 turnaround)
**Verdict**: confirmed, no issues. The row and the one added sentence match the flight log and `docs/dev-testing.md`. Gates at review: `npm test` 7,587 tests (0 fail); typecheck, lint and format:check clean on the staged tree.
**Commit**: the `squawk: turnaround 2026-12-06` commit on `squawk/turnaround-2026-12-06`

## Disposition

**Completed** in the 2026-12-06 turnaround.
