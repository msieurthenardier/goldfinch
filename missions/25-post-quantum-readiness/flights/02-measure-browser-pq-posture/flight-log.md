# Flight Log: Measure the Browser's Post-Quantum Posture

**Flight**: [Measure the Browser's Post-Quantum Posture](flight.md)

## Summary

Planning (2026-12-05). No legs have flown yet.

---

## Leg Progress

---

## Decisions

### Planning probe before locking DD1 and DD2

**Context**: Two design decisions rested on empirical premises. DD1 assumes the trace endpoint reports the client's
real negotiated group. DD2 assumes the net log might reveal which root list was used.

**Decision**: The Flight Director ran a throwaway Electron main script under `node_modules/electron` 45.4.1, with a
scratch `userData` in the session scratchpad. It loaded no app and no profile. The script ran `net.fetch` against
both Cloudflare trace endpoints and wrote a net log:

- Both endpoints returned `tls=TLSv1.3` and `kex=X25519MLKEM768`.
- `SSL_CONNECT` showed `key_exchange_group: 4588`.
- The host's `curl` returned `kex=X25519` from the same endpoint.
- Root store:
  - This build's constants include `CERT_VERIFY_PROC_CHROME_ROOT_STORE_VERSION`.
  - A capture at `everything` level held only `CERT_VERIFIER_JOB` and `CERT_VERIFIER_REQUEST*` events, with no
    verify-proc events.

**Impact**:

- DD1's observable is confirmed.
- DD2 moved from "read it from the net log" to a site differential, with a fallback.
- The planning probe's script becomes DD5's standing probe.

---

## Deviations

---

## Anomalies

---

## Flight Director Notes

- **2026-12-05, flight design review (Architect, sonnet): approve with changes.** No structural blocker was found.
  All medium and low issues were applied to `flight.md` and the spec:
  - **Interstitial picture.** It now comes from `captureWindow`, with the census as the assertion (`cert-blocked`,
    `loadError.name`, `security: 'none'`). `captureScreenshot` shows the hidden guest.
  - **Verify-proc fields.** `isIssuedByKnownRoot` and `verificationResult` are dropped as observables, because they
    are not exposed over MCP.
  - **Net-log host join.** `SSL_CONNECT` carries no host, so it is joined through the source dependency chain, and
    leg 1 pins the capture mode.
  - **Differential order.** The host side is checked first, and its `ca-certificates` version is recorded, because
    Mozilla's bundle may distrust the same CAs. The premise that this Electron uses Chrome's Root Store on Linux is
    stated as unverified.
  - **Probe script.** `--no-sandbox` is required, `userData` is set before ready, exit codes are preserved, and the
    lint, typecheck, Prettier and path-hygiene coverage is stated.
  - **Upgrade rule.** It is widened in place at CLAUDE.md ~150.
  - **Freshness.** Each host is contacted once per jar per launch, Proceed is never pressed, and the relaunch
    re-captures keys.
  - **Second jar.** It is created through `goldfinchInternal.jarsAdd` on a trusted `goldfinch://jars` tab.

  The Architect's questions were answered in the DDs:
  - The probe exits 1 when any one endpoint is classical.
  - Partial wording is agreed by the operator at the end-of-leg-1 gate.
  - The jar-creation mechanism is pinned.

  Not adopted: a unit drift guard between `docs/post-quantum.md`'s versions and `node_modules/electron`. It would add
  code past "measurement only"; it is offered to the operator as an option.

  No second review cycle. The changes correct observables and add precision. No decision was reversed, and no leg
  boundary moved.
