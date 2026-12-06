# Flight Debrief: Measure the Browser's Post-Quantum Posture

**Date**: 2026-12-05
**Flight**: [Measure the Browser's Post-Quantum Posture](flight.md)
**Status**: completed
**Duration**: 2026-12-05 (planning, plan commit `4485c0e`) - 2026-12-05 (HAT, `3bc223b`). This was a single
evening. The behavior-test run is stamped 2026-12-06 because its timestamp is UTC.
**Legs Completed**: 3 of 3 (`measure-posture`, `record-and-standing-check`, `hat-and-alignment`)
**Plugin version**: mission-control 1.2.4

## Outcome Assessment

### Objectives Achieved

- **TLS key exchange: measured and post-quantum.** On Electron 45.4.1 / Chromium 156.0.8078.100, every session we
  measured negotiated `X25519MLKEM768`:
  - the default jar and a second container jar, over both TCP (net-log `key_exchange_group` 4588 on all three
    trace-host handshakes) and QUIC (ServerHello key share 0x11EC);
  - the main process (`npm run tls-posture`);
  - a burner tab, read by the operator;
  - an `npm run pack` build on Linux, read by the operator.
- **Certificate trust: partial, by the operator's decision at the divert gate.** No site gave a live difference
  between Chrome's Root Store and the host list (about 90 hosts tried). The static evidence is:
  - Electron v45.4.1 carries no patch to the root store;
  - it builds its verifier with default parameters;
  - upstream turns the Chrome Root Store on by default on Linux from Chrome 114.

  The P-256 CA distrust (Chrome 164, from 2027-03-15) is now the planned differential, in step 6 of
  `tls-pq-posture`.
- **A standing check exists.** It has three parts:
  - `npm run tls-posture`, a seconds-long probe with a unit-tested pure core;
  - the `tls-pq-posture` behavior spec, `active`, which passed 8 of 9 with step 7 version-gated;
  - the CLAUDE.md rule, widened from every major bump to every Electron bump.
- **One page answers "is Goldfinch post-quantum?"**: `docs/post-quantum.md`. The release-trust watch item is now in
  `docs/RELEASING.md`.
- **A real defect was found as a side effect.** The internal session's spellchecker downloads a Hunspell dictionary
  from a Google cache host. This is squawk 0233, deferred.
- `src/` is unchanged (DD7).

### Mission Criteria Advanced

- **"The browser's post-quantum posture is measured and recorded"**: advanced, not met.
  - The key-exchange half, the re-runnable check and the upgrade rule are done.
  - The root-store half is partial until a Chromium 164 build runs on or after 2027-03-15.
  - The criterion is left unchecked in `mission.md` and annotated.
- **Known issue "Release trust rests on others' signatures"**: recorded in `docs/RELEASING.md` as asked. It stays
  open as a watch item.
- **Open question "Does Electron 45.4.1 negotiate X25519MLKEM768 … Chrome Root Store constraints?"**: answered (yes /
  statically likely) and annotated.

## What Went Well

- **A planning probe before the decisions were locked.**
  - The Flight Director's throwaway Electron main script settled DD1 (the trace endpoint works under `net.fetch`) and
    disproved a planned observable (the net log does not name the root list) before the design review.
  - Both facts are cited in `flight.md`.
- **A divert gate with the fallback wording agreed in advance.**
  - DD2 wrote the "partial" outcome before anyone ran a host.
  - When the differential failed, leg 1 stopped and the operator chose. That choice was to accept partial, add the
    static Electron check, and add the P-256 step.
  - There was no rework and no change of scope.
- **Turning the distrust itself into the differential.** The P-256 step gives the open criterion a defined, dated way
  to close. The Architect called it the best idea in the flight.
- **The net-log join was solved despite the planning finding.**
  - `SSL_CONNECT` carries no host. Leg 1 found the `SOCKET_ALIVE` → `source_dependency` → `SSL_CONNECT_JOB` →
    `group_id` chain at the default capture mode.
  - The Validator re-derived the join independently in the behavior test and got the same answer.
- **Measurement only, as designed.** The flight never drifted into fixing what it found:
  - the spellcheck download became squawk 0233;
  - the root-store gap became a dated spec step.
- **The behavior test in live mode.** The Executor and Validator were resumed per checkpoint, with Validator turns
  overlapped only where the next actions could not change the judged evidence.
  - It caught an unverified claim: "personal is the default jar". It was closed from the app's own record in the
    next step.
  - Its closing notes produced eight concrete spec improvements, six of which were applied the same night.
- **The gates ran on the staged tree, per Flight 1's new CLAUDE.md rule.** `path-hygiene` was green at every commit.
  Two near-misses (quoted elided home paths) were caught before commit, not on `main`.
- **First-cycle review.** The flight-end Reviewer confirmed with no blocking issues and re-ran the probe itself.

## What Could Be Improved

### Process

- **The planning probe asked whether the observable works, but not whether the thing to observe exists.**
  - DD2 assumed a live site that Chrome refuses and the host list accepts. Every dated distrust named in `flight.md`
    (Entrust, Chunghwa, Netlock) had already been neutralised by cross-signing to roots Chrome keeps.
  - A ten-minute host sweep at planning would have predicted "partial", and the static Electron check could have
    been planned from the start instead of arriving at the divert gate.
- **The test sites share the hazard they are meant to detect.**
  - Both trace hosts chain through `Google Trust Services WE1`, a P-256 CA. At Chromium 164 the kex steps may be
    blocked by the very distrust the P-256 step measures.
  - DD1's "triage against the second endpoint" gives less independence than it seemed: same operator, same CA
    family.
  - Step 7 records this, but replacement hosts should be chosen before the bump, not during it.
- **The spec's P-256 gate checked the version but not the date.**
  - The announcement is Chrome 164 **and** 2027-03-15. A Chromium 164 build run earlier could carry the constraint
    and still accept the chain, which the spec would have scored as a fail.
  - Fixed in this debrief: steps 6 and 7 now gate on both.
- **A HAT answer of "pass" lost the evidence.**
  - The operator answered AC1 with "pass", and the Flight Director moved on. The burner row therefore says "exact
    value not recorded".
  - The guided step should ask for the line itself, or the Flight Director should ask once more before recording.
- **A hygiene slip at HAT teardown.** The check that the dev instance was the scratch one ran in the same command as
  the kill, joined with `;`. The check read 0 (it did not match) and the kill ran anyway. The target was the right
  process, but next time verify first and kill only on success. It is recorded in the flight log.
- **Mixed timestamps in the flight log.** The behavior-test entries carry UTC dates (12-06) and the rest local (12-05).
  It is harmless, but a reader has to work it out.

### Technical

- **The probe's exit-code contract has two small gaps** (Reviewer notes 2 and 3, confirmed by the debrief Developer):
  - `docs/post-quantum.md` says exit 1 means "a classical group". A response with no `kex=` line also exits 1 (the
    behaviour is deliberate, and `tls-trace.test.js` pins it).
  - A synchronous throw in the probe's top-level setup (`readdirSync`, `mkdtempSync`, `setPath`, all before the
    `.then` chain) would exit with Node's code, not 2.
- **The probe leaves Chromium's temp directory** until the next run sweeps it. This is the Reviewer's note 1. The
  sweep could also remove a concurrent run's directory, which is negligible for a manual tool.
- **The packaged read was not sandboxed.**
  - DD4 says the operator's packaged read "covers" the dev launch's `--no-sandbox` difference. But the unpacked build
    on a dev host also needs `--no-sandbox` (no setuid helper), and it was launched that way. The sandboxed shipping
    case was not read.
  - The risk to TLS is low: the network service runs in its own process regardless. But `docs/post-quantum.md`'s
    packaged row does not say it.
  - Windows and macOS packaged builds were not read either. The doc stamps "Linux".
- **Static evidence needs a manual re-read at every Electron bump.** The evidence is tag-pinned URLs into Electron's
  `patches/`, and nothing flags a new patch touching the root store. A grep-AC over `patches/` at the new tag, in the
  repo's grep-AC convention, would make it mechanical.
- **The doc's version stamp is updated by hand.** A drift guard against `process.versions` is not possible offline in
  `npm test`; the standing recipe (CLAUDE.md, RELEASING.md) is the guard. This is accepted.
- **The net-log step is the spec's most fragile.** It depends on Chromium event names (`SOCKET_ALIVE`,
  `SOCKET_POOL_CONNECT_JOB_CREATED`) that any bump can rename. Decision: it stays corroboration, written into the
  spec, and is not shipped as a tool.
  - If step 4 ever becomes a gate, or is run at every bump, ship the join as `scripts/lib/` plus a fixture-based unit
    test, like `tls-trace`.
  - Jar attribution by socket order also stays as written.
- **`isPqHybrid` matches the substring `MLKEM`.** It would accept an unknown group name containing it. That is
  acceptable for a posture probe, and noted here.

### Documentation

- **Electron 45.4.1 has an ESM main-process trap: top-level `await app.whenReady()` hangs.** It is recorded only in
  the probe's comment and the flight log. The next Electron main script would rediscover it. One line belongs in
  `docs/dev-testing.md`, re-measured at the next bump.
- **`docs/post-quantum.md`'s exit-code line and packaged row** need the two wording fixes above.
- **CLAUDE.md is not changed by this debrief.** The Commands line and the upgrade rule landed in leg 2. The ESM trap
  is a dev-testing detail, not an architecture rule.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|---|---|---|
| DD2's live differential fell back to "partial" | No differential site exists on Chromium 156; cross-signing neutralised the dated distrusts | **Yes**: in a measurement flight, write the fallback wording before running, and stop at an operator gate |
| A static Electron-source check was added at the divert gate (leg 2) | The operator's choice when the live differential failed | **Yes**: probe for the observed thing's existence at planning, so static evidence is planned rather than added |
| P-256 distrust step added to the spec (leg 2) | It is the first real differential, and it closes the criterion at Chromium 164 | Yes, as a pattern: use the next scheduled distrust as the test |
| Net-log join found (planning said the log names no host) | Source-dependency chain at the default capture mode | No: keep it as corroboration unless it becomes a gate |
| Probe uses a `.then` chain, not top-level await | ESM main hangs on `await app.whenReady()` on 45.4.1 | Document the trap; re-measure per bump |
| Probe clears spellcheck languages | Avoid the gvt1.com dictionary download (squawk 0233's mechanism) | Re-check after 0233 lands (the probe is outside the app, so it likely still needs it) |
| Spec steps 6 and 7 gated on date as well as version (this debrief) | The announcement has both conditions | Yes: a dated platform change is gated on both |
| Packaged HAT read ran `--no-sandbox` | The unpacked build has no setuid helper on a dev host | No; say so in the doc row |

## Key Learnings

1. **"Does the observable work?" and "does the thing to observe exist?" are separate planning questions.** The
   planning probe asked the first, and the flight paid for not asking the second. A differential needs a live
   example, and today's distrusts get routed around by cross-signing.
2. **A pre-agreed partial fallback turns a failed measurement into a scoped result.** There was no rework, no scope
   creep, and an honest criterion left open with a dated route to close.
3. **A standing check can break on exactly the upgrade it exists for.** The Cloudflare trace hosts chain through a
   P-256 CA. Before a check is relied on at a future version, verify that its own fixtures survive that version.
4. **A dated platform change has two conditions.** "Chrome 164, from 2027-03-15" means a version check alone gives a
   false fail on an early build.
5. **"DD says the operator's read covers X" needs checking at the HAT.** The packaged-build launch recipe on a dev host
   forces `--no-sandbox`, so the read could not cover the sandbox difference DD4 said it would.

### Test metrics

| Run | Tests | Pass | Fail | Skip | Todo | Wall clock |
|---|---|---|---|---|---|---|
| This debrief, flight branch @ `3bc223b` | 7,586 | 7,581 | 0 | 1 | 4 | 9.27 s |
| M25 F1 debrief, `main` @ `6cc6882` | 7,580 | 7,574 | 1 | 1 | 4 | 9.9 s |
| M24 F3 debrief | 7,378 | | | | | 10.5 s |
| M24 F1 debrief | 7,382 | | | | | 8.9 s |

- **The count rose by 6:** the five `tls-trace` tests plus one from the squawk turnaround (#319). The new file's time
  is negligible.
- **Zero failures.** Flight 1's one failure (`path-hygiene` on an unstaged flight log) did not recur, because the
  gates now run on the staged tree.
- **Wall clock is flat** at about 9-10 s.
- **`ipc-gate-invariant` is the slowest single test** at 1.18 s inside the full run, against 0.64 s standalone in
  F1. This is contention from parallel files, not a regression.
- No flakes in one run. The skip and the four todo are the known capture cases.
- Per-file timings were not available: `node --test` over a glob prints none, so the Developer listed the slowest
  tests instead.

## Methodology Observations

All observations are against mission-control **1.2.4**.

1. **`flight` Phase 4, premise audit: there is no prompt for "does the observed thing exist?"**
   - *What the skill did.* It asks the apparatus to be audited on two axes: can it act, can it observe. The Flight
     Director audited both, with a probe.
   - *What was missing.* A third question for measurement and differential designs: does the condition the test
     needs (a site, a record, a failure mode) exist in the world today?
   - *Cost.* DD2's differential failed after about 90 hosts, the divert gate fired, and the static check was added
     to leg 2 instead of planned.
   - The fallback design absorbed it, so the cost was time, not rework.
2. **`flight` Phase 4: fixtures that the future condition will break.**
   - *What happened.* The spec built for the Chromium 164 re-test uses trace hosts whose own chains the Chromium 164
     distrust may block. Nothing in the skill prompts the author to check a standing check's fixtures against the
     future state it targets.
   - *Cost.* None yet. It was found at leg 2 and recorded as step 7. It will cost a scramble at the bump if replacement
     hosts are not chosen beforehand.
3. **`agentic-workflow` 2b, HAT legs: there is no rule that the operator's report carries the evidence.**
   - *What happened.* The skill says to guide one step at a time and wait for results. The operator answered "pass",
     and the Flight Director accepted it.
   - *Expected.* The HAT protocol would have the Flight Director ask for the observable itself (the line, the value)
     when an AC records a value, not only a verdict.
   - *Cost.* One doc row reads "exact value not recorded". The evidence can't be recovered without a re-run.
4. **`behavior-test` Phase 5: closing summaries arrive after the spec has been judged, so spec fixes land late.**
   - The Validator's eight spec observations came in its closing turn. The Orchestrator applied six of them to the
     spec after the run.
   - That is the right order for one run, but the skill gives no step for "fold closing spec observations into the
     spec, and log which were declined". The Flight Director improvised it and recorded the declines in the flight
     log.
   - *Cost.* Small. Two observations were deferred to this debrief by hand.
5. **`behavior-test` live mode with overlapped turns worked a second time (credit).** This is the same pattern as
   Flight 1 observation 5. The overlap held, and each checkpoint's evidence was saved before the next began. Seen in
   two consecutive flights, the case for the skill naming this optimization and its safety condition is stronger.
6. **`agentic-workflow` Phase 3 / `mission`: no closing hook for a criterion that is "partial by design".**
   - The criterion's other half can only close at a future platform version (Chromium 164, about 2027-03). The skill
     can check off a flight, but nothing carries "re-test at version X, then tick criterion Y" beyond an annotation.
   - This is the same shape as Flight 1 observation 6: a criterion owned by a later process.
   - *Cost.* A risk of a stale annotation, if the mission ends before Chromium 164 ships.

## Recommendations

1. **Before the Electron bump that reaches Chromium 164, plan the re-test as its own small flight or a maintenance
   item.** Tie it to that bump, not to the date, and run it on or after 2027-03-15. It should:
   - choose trace hosts whose chains carry no P-256 CA;
   - state in advance what each outcome means: blocked passes and closes the criterion; loads secure fails and needs
     its own planning;
   - tick the mission criterion and update `docs/post-quantum.md`.
2. **Fix the two probe/doc exit-code gaps and the packaged-row sandbox note as squawks.** These are Reviewer notes 2
   and 3, plus the sandbox observation (see Action Items). Each is a one-line change.
3. **Record the ESM `await app.whenReady()` trap in `docs/dev-testing.md`**, so the next Electron main script does not
   rediscover it, and re-measure at the next bump.
4. **Add an existence check to measurement-flight planning.** Before locking a differential DD, sweep for one live
   instance of the condition. Carry this into the remaining Mission 25 planning and the mission debrief.
5. **Complete squawk 0233 at the next turnaround,** then re-run step 4's net-log join to confirm the gvt1.com
   handshake is gone.

## Action Items

- [x] Squawk **0234**: `docs/post-quantum.md` exit-code line should say exit 1 is "a classical group or no `kex=` line"
      (servicing, routine).
- [x] Squawk **0235**: `scripts/tls-posture-probe.mjs` top-level setup throw should exit 2 (defect, routine).
- [x] Squawk **0236**: `docs/post-quantum.md` packaged-build row should state the read ran with `--no-sandbox` on Linux only
      (servicing, routine).
- [x] Squawk **0237**: `docs/dev-testing.md` should record the ESM main-process top-level-await hang on Electron 45.4.1
      (servicing, routine).
- [ ] Plan the Chromium 164 re-test (Recommendation 1). It needs design (host choice, outcome rules), so it is not a
      squawk.
- [ ] Squawk 0233 at the next turnaround (already logged).
- [x] Spec steps 6 and 7 gated on the 2027-03-15 date as well as the version (done in this debrief).
- [ ] Carry Methodology Observations 1-6 to the Mission 25 debrief.
