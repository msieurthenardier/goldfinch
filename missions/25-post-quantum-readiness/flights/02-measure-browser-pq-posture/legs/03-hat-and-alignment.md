# Leg: hat-and-alignment

**Status**: completed
**Flight**: [Measure the Browser's Post-Quantum Posture](../flight.md)

## Objective

The operator confirms two cases that automation cannot reach (DD4):

- **A burner tab.** Automation cannot open one.
- **A packaged build.** It refuses `--log-net-log` and has no dev mint.

In each case the operator reads the `kex=` line by eye. The operator also reads `docs/post-quantum.md` for
alignment. This leg is interactive: no Developer and no Reviewer. The Flight Director guides the operator one step
at a time.

## Context

- Leg 1 measured `X25519MLKEM768` in the default jar and a second jar, over TCP and QUIC, on a dev launch. The
  behavior test `tls-pq-posture` passed on 2026-12-06.
- A burner tab is a session partition like any other jar (`burner:<digits>`). `onSessionCreated` installs the same
  handlers on it. The burner check confirms that no partition-specific path changes the TLS offer.
- The packaged build is `npm run pack`, giving `dist/linux-unpacked/goldfinch`. Rebuilt for this leg on 2026-12-05
  from the flight commit.
- **Launching the packaged build on a dev host** (CLAUDE.md, *Packaged build on a dev host*;
  `docs/dev-testing.md`):
  - `HOME` and `XDG_CONFIG_HOME` both point to scratch directories.
  - `--no-sandbox` is required: the unpacked build has no setuid sandbox helper.
  - Wayland switches as `decideOzonePlatform` decides.
  - **No dead proxy**, because this check needs the real network. A fresh scratch profile has no tabs to restore,
    so nothing outside is reached unasked.

## Acceptance Criteria

- [x] **AC1. Burner tab.**
  - Setup: on a dev launch with a scratch profile, the operator opens a burner tab and goes to
    `https://www.cloudflare.com/cdn-cgi/trace`.
  - Pass: the page shows `tls=TLSv1.3` and a `kex=` value containing `MLKEM`.
  - Also recorded: the `http=` value.
- [x] **AC2. Packaged build.**
  - Setup: in the packaged build, launched as described in Context, the operator opens
    `https://www.cloudflare.com/cdn-cgi/trace` and `https://pq.cloudflareresearch.com/cdn-cgi/trace`.
  - Pass: each page shows `tls=TLSv1.3` and a `kex=` value containing `MLKEM`.
  - Also recorded: the `uag` line, which carries the Electron and Chromium versions.
- [x] **AC3. Document rows.**
  - `docs/post-quantum.md`'s rows *Burner tab* and *Packaged build* read the measured result, the date and the
    versions, instead of `pending operator check`.
- [x] **AC4. Alignment.**
  - The operator has read `docs/post-quantum.md`.
  - Any change the operator asks for is applied, or logged with its disposition, through the fix-vs-feature gate.

## Verification Steps

The Flight Director guides the operator through each step, one at a time:

1. AC1, the burner tab.
2. AC2, the packaged build.
3. The rows for AC3.
4. The read-through for AC4.

**Fixes.** A failure, or a requested document change, is fixed by a spawned Developer. The step is then re-verified.

**Commit.** The changes are committed when every step passes.
