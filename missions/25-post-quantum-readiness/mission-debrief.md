# Mission Debrief: Post-Quantum Readiness

**Date**: 2026-12-19
**Mission**: [Post-Quantum Readiness](mission.md)
**Status**: completed
**Duration**: 2026-12-05 - 2026-12-06 (both flights landed and debriefed; follow-up squawks 0231-0237 by 2026-12-06; shipped in v0.20.0)
**Flights Completed**: 2 of 2
**Plugin version**: mission-control 1.2.6 at this debrief (both flights ran on 1.2.4)

This debrief was written 13 days after the mission's last flight landed. In between, Mission 26 was planned and flown, two sorties landed, and the mission stayed `active`. See Methodology Feedback, observation 1.

## Outcome Assessment

### Success Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| No newly written vault data depends on public-key cryptography | met | Flight 1. `GFADMIN-` symmetric secret in `mrk.adminSecret`; setup mints no admin key; both exports carry no admin lock; `no-x25519-writer-invariant.test.js` pins the absence of any writer (neuter-verified) |
| An admin key minted before the change keeps working until replaced | met | Flight 1 AC4 (a pre-change store's key opened every vault on the new tree); `vault-admin-key-transition` 9/9; HAT H5 saw an old-key session lose access within 15 s of Replace |
| A replacement admin key unlocks every vault, including a later jar | met | Flight 1, `vault-admin-key-transition` |
| Warning dot while a retired lock remains, clearing on every path without restart | met | Flight 1. Dot and sr-only description are behavior-tested; the menu text was walked by eye at the HAT |
| The operator can clear the warning without holding an admin key | met | Flight 1, Remove admin key behind the master password |
| Backups keep restoring | met | Flight 1, known-answer fixture of the pre-change format; restore leaves no admin lock (ruling 8 as superseded) |
| The vault documentation tells the truth under a quantum assumption, and the release notes carry the backup instruction | met | Docs in Flight 1 (`docs/vault.md` *Under a quantum assumption*). The release-note half shipped in `docs/releases/v0.20.0.md` lines 8 and 12, but nobody ticked the criterion until this debrief |
| The browser's post-quantum posture is measured and recorded | partially met | Key exchange: hybrid `X25519MLKEM768` everywhere measured (Flight 2; re-measured on 45.6.0 for v0.20.0). Re-runnable check and Electron-bump rule exist. Root-store inheritance: static evidence only, and it cannot be measured before a Chromium 164 build runs on or after 2027-03-15. **Operator ruling at this debrief: close the mission, leave the criterion open, and track the re-test as squawk 0250 (deferred)** |

### Overall Outcome

The mission delivered what it promised. This was the one real exposure the 2026-12-05 audit found: an X25519 lock on the vault's root key in every profile and every backup. Now the app writes no public-key lock of any kind. Old admin keys keep working until the operator acts, a warning shows while one remains, and Remove gives a way out for a lock nobody holds. The operator lost no access at any point, which was ruling 1's hard requirement.

The browser half was always measurement, and it found nothing to fix: TLS is post-quantum hybrid on the shipping Electron. The one open question, whether Chrome's root-store constraints reach Electron, cannot be answered until 2027-03-15. The flight turned that into a dated, defined test instead of leaving it as an open-ended unknown.

The outcome was still the right goal at the end. The lattice papers that partly prompted the mission also lowered confidence in ML-KEM, so "use no public-key primitive in the vault" was a better answer than "swap X25519 for a post-quantum KEM". The constraints section made that call at planning, and nothing since has argued against it.

Value delivered: an operator with existing backups has a stated remedy (Rotate Everything, then delete old backups) in the docs and in the v0.20.0 notes, and every new profile and backup is clean.

## Flight Summary

| Flight | Status | Key Outcome |
|--------|--------|-------------|
| 01 Retire the vault's public-key lock | landed | Symmetric admin secret; X25519 read-only; Replace / Remove; warning dot, menu entry and vault-page status line; threat model rewritten. 3 legs, first-cycle flight review, HAT with no fixes. Broke `main` once (`path-hygiene` on an unstaged flight log), fixed on the debrief branch |
| 02 Measure the browser's post-quantum posture | completed | `X25519MLKEM768` on every session, TCP and QUIC, dev and packaged (Linux); `npm run tls-posture`; `tls-pq-posture` spec; `docs/post-quantum.md`; Electron-bump rule widened to every bump. Root-store half partial at the divert gate (operator's call). Found squawk 0233 (spellcheck dictionary download), since fixed |

**Flight patterns.** Both flights went smoothly, for the same reason: the riskiest premise was measured before anything depended on it. Flight 1 ran AC0 on a `97427a1` worktree before any source change, and Flight 2 ran a planning probe before the design decisions were locked. Both had a fallback agreed in advance (ruling 9 for Flight 1, DD2's "partial" wording for Flight 2). When Flight 2's differential failed after about 90 hosts, there was no rework.

The friction in both flights came from process, not from the technology:
- gates run before staging (F1);
- a state-matrix gap that cost a second leg-design review (F1);
- a HAT "pass" that lost its evidence (F2).

## What Went Well

- **Spike-first, confirmed by the operator as the practice to keep.** It worked at every level of this mission:
  - The mission's audit cited every call site (`vault-crypto.js:531`, `vault-store.js:1597`, …).
  - Flight 1's AC0 measured the older-build premise.
  - Flight 2's planning probe settled DD1 and disproved a planned observable before review.
  - Ruling 8 was superseded at Flight 1 planning because checking the code showed its premise ("restore gives back the admin key") was false. The project's "show me the line" rule caught it before a flight was built on it.
- **"Retire a primitive" is now a recipe.** The Architect called out four parts as reusable:
  1. an independent raw-`node:crypto` oracle;
  2. a neuter-verified no-writer source scan;
  3. a pre-change cross-check;
  4. "accept both kinds, write only the new".

  Add a fifth: one tri-state reader (`adminLockState`) that every surface uses.
- **"Measure, then record" is now a template for posture work on external dependencies.** It has four parts: a probe script with a unit-tested pure core, a page in `docs/`, a behavior spec, and an Electron-bump rule. Each part has an owner, and the bump rule makes it recur.
- **Fail-closed by construction.**
  - An admin automation grant records which lock it opened and loses its keys when that lock changes.
  - An unknown step-up mode is refused instead of minting (`menu-overlay.js:1414-1418`).
- **Autonomy was right.** The operator confirmed that handoffs and crew autonomy needed no change. Both flight reviews confirmed on the first cycle, and the Flight 1 HAT needed no fixes.
- **Follow-ups closed fast.** Squawks 0231-0237 were all completed by 2026-12-06, and none was structural (the Architect confirmed that no technical carry-over remains).

## What Could Be Improved

- **The mission was left open for 13 days.** Nothing after Flight 2's debrief pointed at this debrief. The operator confirmed this: "nothing prompted it". The cost:
  - the release-note half of the documentation criterion sat unticked for two weeks after v0.20.0 shipped it;
  - the Chromium 164 re-test had no tracked artifact (the Architect found no squawk, job or check that would notice it);
  - Mission 26 started while this mission was still `active`.
- **Criteria owned by a later process have no closing hook.** This happened in both flights:
  - release notes are written at release prep (F1);
  - the root-store half belongs to a future Chromium version and date (F2).

  Each was handled by an annotation in `mission.md`, and both annotations went stale or untracked. At mission planning, split such criteria out and give each one a trigger artifact.
- **The standing TLS check can break on the very upgrade it exists for.** Both trace hosts chain through Google Trust Services WE1, a P-256 intermediate. At Chromium 164 after 2027-03-15, steps 1-3 may be refused by the distrust that step 6 measures, and the probe would report exit 2 ("fetch failed"), which looks like a regression. Choose replacement hosts before that bump, not during it (squawk 0250 carries this).
- **The design missed state matrices for warning surfaces.** "Review admin key…" opening a silent locked page was a design question, and the leg review caught it instead of the flight design (F1).
- **HAT evidence:** a value-recording step accepted "pass" without the value, so the burner row in `docs/post-quantum.md` reads "exact value not recorded" (F2).

## Lessons Learned

**Technical**
- Removing a primitive takes two stages: "write never" now, "read never" later. Stage two needs its own trigger.
  - The Architect counts about 15 sites in `vault-store.js` that still know `adminPublicKeyB64` / `mrk.admin`:
    - the bundle normalisers (~746-909);
    - the manager parse invariant (~1223-1233);
    - the unlock identity `x25519:<pub>` (~1760, ~1793);
    - Replace/Remove (~2149-2191);
    - the dispatchers `openAllWithAdminKeyGrant` / `openAllWithAdminKey` (~4612, ~4650).
  - Nothing names when the read path may be deleted, so without a decision it is permanent.
- A dated platform change has two conditions (version **and** date). A check gated on only one gives a false result.
- The `vault-stepup` card now branches on `mode` in at least five places in `menu-overlay.js` (3,227 lines; verified). A mode table (`{ title, submitLabel, errorCopy, invoke }`) would shrink every site, and is due before a fifth mode.

**Process**
- Gates run on the staged tree. This was learned the hard way in F1, is now a `CLAUDE.md` rule, and was held in F2 with two near-misses caught.
- "Does the observable work?" and "does the thing to observe exist?" are separate planning questions (F2). A ten-minute existence sweep would have predicted "partial".
- A pre-agreed fallback turns a failed measurement into a scoped result instead of rework.

**Domain**
- Rotating an admin key re-seals the same root key, so it protects nothing already exported. Only a compromise rotation does. Operators need to be told this explicitly; the docs and v0.20.0 notes now say it.

## Methodology Feedback

Findings 2-8 restate observations already in the two flight debriefs (`flights/01-…/flight-debrief.md` and `flights/02-…/flight-debrief.md`), so a sweep should count each occurrence once. Service reports 0002, 0007 and 0011 (2026-12-15) already swept F1 observations 3 and 5, F2 observation 5, and a Flight 2 design-claim escape. They are listed below only for the recurrence count.

1. **Methodology observation (new at mission level): nothing prompts the mission debrief when a mission's last flight lands.**
   - *What happened.* `agentic-workflow` Phase 3's hand-off recommends `/mission-control:flight-debrief` (SKILL.md ~142). `flight-debrief` points at `mission-debrief` only as a later reader of its record (~130) and checks only whether routine maintenance is due. Neither says "this was the mission's last planned flight; run `/mission-control:mission-debrief` next".
   - *What was expected.* When the flight debrief closes the last flight on a mission's list, or every listed flight is checked, its closing summary should recommend the mission debrief, as it already does for maintenance.
   - *Cost.* Both missions 25 and 26 went undebriefed, for 13 days and 1 day; the operator confirmed nothing prompted it.
     - A shipped criterion stayed unticked.
     - A dated re-test had no tracked artifact.
     - The mission boundary's routine-maintenance check never ran (it follows the mission debrief).
     - The next mission was planned while this one was still `active`.
   - *Where.* `flight-debrief` closing summary / `agentic-workflow` Phase 3 step 7, plugin 1.2.4-1.2.6.
   - *Recurrence.* 2 of 2 missions in this window (25 and 26). Record it once; the Mission 26 debrief cites this entry.
2. **Methodology observation: a success criterion owned by a later process has no closing hook.**
   - Seen in 2 of 2 flights: F1 observation 6 (release notes) and F2 observation 6 (Chromium 164).
   - *Cost.* Observed at this debrief: the release-note half shipped in v0.20.0 and was never ticked, and the root-store half had no tracked artifact until squawk 0250.
   - *Where.* `mission` skill, success criteria authoring; `mission-debrief` Phase 9. Plugin 1.2.4.
3. **Methodology observation: `agentic-workflow` Phase 2d commit step ran gates before staging.**
   - Seen in 1 of 2 flights (F1 observation 1).
   - *Cost.* `main` went red until the debrief branch merged.
   - *Local fix already applied:* the `CLAUDE.md` rule "Gates run on the staged tree", held in F2.
   - Plugin 1.2.4.
4. **Methodology observation: `flight` Phase 4 has no "does the observed thing exist?" premise question.**
   - Seen in 1 of 2 flights (F2 observation 1).
   - *Cost.* About 90 hosts tried before the divert gate, and a static check added mid-flight instead of planned.
   - Plugin 1.2.4.
5. **Methodology observation: HAT protocol accepts a verdict without the value.**
   - Seen in 1 of 2 flights (F2 observation 3).
   - *Cost.* One unrecoverable doc row.
   - Plugin 1.2.4.
6. **Methodology observation: state-matrix gaps reach leg design.**
   - Seen in 1 of 2 flights (F1 observation 2).
   - *Cost.* One extra leg design-review cycle and a stale flight note.
   - Plugin 1.2.4.
7. **Already reported: flight spec not back-propagated after a leg design change.**
   - Seen in 1 of 2 flights (F1 observation 3).
   - In service report 0011.
8. **Already reported (credit): behavior-test overlapped turns.**
   - Seen in 2 of 2 flights.
   - In service report 0007.
9. **Local fix (not yet applied): implementing Developers don't get the project's apparatus notes.**
   - Seen in F1 (observation 4).
   - `.flightops/agent-crews/leg-execution.md` has no pointer to `docs/dev-testing.md` *Reaching internal pages* or to the behavior-test crew's apparatus notes (verified: no match for "apparatus", "internal page" or "dev-testing" in that file). The crew file is the project's to customize. See Action Items.
10. **Local lesson: a standing check's fixtures can be broken by the future condition it targets** (F2 observation 2).
    - No cost yet. Squawk 0250 carries the host re-choice.
11. **Local lesson: fold the behavior test's closing spec observations into the spec** (F2 observation 4).
    - Small cost, improvised well. Not a defect.

## Action Items

- [x] Tick the documentation criterion in `mission.md` (release notes shipped in v0.20.0); mark the mission `completed`. *(this debrief)*
- [x] Squawk **0250** (deferred): Chromium 164 root-store re-test. It is triggered by the Electron bump that reaches Chromium 164, run on or after 2027-03-15. Choose trace hosts with no P-256 CA beforehand; then run `tls-pq-posture` steps 6-7, update `docs/post-quantum.md`, and tick this mission's last criterion. If it needs design when picked up (host choice, outcome rules), escalate to a sortie.
- [ ] Decide when the X25519 read path may be deleted: a version floor, or "after N releases". Then plan a removal: the store's legacy branches, the fate of a still-retired lock (refuse once, or force migration), and whether `retiredAdminLock`, the dot and `remove-admin` stay as tombstones. *(Next vault mission; needs design.)*
- [ ] Before the next `vault-stepup` mode: replace the mode ternaries in `menu-overlay.js` with a mode table. *(Maintenance item.)*
- [ ] Next run of `vault-admin-key-transition`: confirm step 9's added old-key assertion (carried from F1).
- [ ] Key exchange on Windows and macOS packaged builds is unmeasured (Linux only). Read `tls-posture` at the next Windows HAT.
- [ ] Local fix: add a pointer to `docs/dev-testing.md` *Reaching internal pages* and the apparatus rules in `.flightops/agent-crews/leg-execution.md`'s Implement prompt (Methodology Feedback 9; operator decision).
- [ ] Routine maintenance is due at this mission boundary. The last report is `maintenance/2026-11-18.md`, and Mission 25, Mission 26 and sorties 11-12 have landed since. Run `/mission-control:routine-maintenance` after the Mission 26 debrief.
