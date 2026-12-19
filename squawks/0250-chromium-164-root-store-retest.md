# Squawk 0250: Re-test root-store inheritance at Chromium 164

**Status**: deferred
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report

Mission 25's last success criterion is still open: "the browser's post-quantum posture is measured and recorded". The key-exchange half is done. The root-store half has static evidence only, because no live site shows a difference between Chrome's Root Store and the host list on Chromium 156.

Chrome stops trusting ECDSA P-256 certificate-authority keys from Chrome 164, starting 2027-03-15. That change is the first real differential, and step 6 of `tls-pq-posture` was built for it. Until this squawk existed, the re-test was recorded only as prose: `mission.md`, `docs/post-quantum.md` and the spec. Nothing would notice when it came due (Mission 25 debrief).

## Evidence

- `missions/25-post-quantum-readiness/mission.md`: the success criterion on measuring and recording posture, left open by operator ruling at the mission debrief (2026-12-19).
- `tests/behavior/tls-pq-posture.md` steps 6-7 gate on both conditions: Chromium ≥ 164 **and** a date on or after 2027-03-15.
- Today's build: Electron 45.6.0, Chromium 156 (`package.json`).
- **Hazard.** Both trace hosts chain through Google Trust Services WE1, a P-256 intermediate (`docs/post-quantum.md`, spec step 7).
  - At Chromium 164 after the date, the key-exchange steps may be refused by the same distrust.
  - `npm run tls-posture` would then exit 2 ("fetch failed"), which looks like a regression.

## Corrective Action

*(written at completion)*

The intended work, in order:
1. Before the bump, choose trace hosts whose chains carry no P-256 CA, and update the probe, spec and doc.
2. On the bump to Chromium 164 or later, on or after 2027-03-15, run `npm run tls-posture` and `tls-pq-posture` (steps 6 and 7 included).
3. Record the result in `docs/post-quantum.md` with the Electron and Chromium stamp, and tick Mission 25's criterion with the run log as evidence.

What each outcome means, decided in advance:
- The P-256-chained site is blocked: root-store constraints are inherited, the criterion closes.
- It loads as secure: they are not inherited. That needs its own planning, so escalate.

## Verification

*(written at completion)* The run log of `tls-pq-posture` on the Chromium 164+ build, and the updated `docs/post-quantum.md` stamp.

## Sign-Off

*(written at completion)*
**Reviewer**:
**Verdict**:
**Commit**:

## Disposition

**Deferred**: the condition it measures does not exist yet. Revisit when an Electron bump reaches Chromium 164 or later and the date is on or after 2027-03-15, whichever comes later. Choose the replacement trace hosts before that bump. If choosing hosts or the outcome rules needs real design when this is picked up, escalate it to a sortie (Mission 25 Flight 2 debrief, Recommendation 1).
