# Mission Debrief: Maintenance

**Date**: 2026-12-20 (revised the same day through `/mission-control:mission-debrief`)
**Mission**: [Maintenance](mission.md)
**Status**: completed
**Duration**: 2026-12-19 - 2026-12-20
**Flights Completed**: 2 of 2
**Plugin version**: mission-control 1.2.6

The operator asked for the mission to be completed autonomously. The Flight Director (FD) made the design rulings, which are recorded in each flight log. The operator merged the PRs and walked the hands-on checks.

**How this debrief was made.** A first version was written directly by the FD from the two flight debriefs and merged in #344. That version had no crew interview and no operator interview. The operator asked for the skill to be run properly, and this revision adds:
- an Architect interview across the whole mission, including a critique of the first version;
- an operator interview;
- the hands-on results that came in after the first version.

## Outcome Assessment

### Success Criteria Results
| Criterion | Status | Notes |
|-----------|--------|-------|
| A page's `beforeunload` guard can no longer silently trap the operator's navigation | met | Unit tests and the live `beforeunload-navigation` spec (5/5 judged) cover it. The operator walked the dialog by hand on 2026-12-20 and it passed. The walk covered Back on a guarded page (which needs a history entry first) and the Leave and Stay answers. A navigation the page starts itself is unchanged by design (stated residual) |
| A local-PDF token is never live while another contents shares its partition | met | One predicate covers create, re-arm, serve and Retry. It is proven by unit tests, live (`local-pdf` step 8c), and a real-registry test (squawk 0276) |
| No local-PDF token reaches the download record | met | `recordUrlFor`, plus a one-time rewrite of old records at load. The operator saved from the viewer by hand. The stored record read `real.pdf`, address `goldfinch-file:`, state `completed` |
| `register-tab-ipc.js` no longer owns the local-PDF create branch and re-arm | met | They now live in `local-pdf-tab.js` (`register-tab-ipc.js` went from 1750 to 1689 lines). The pins moved with them and were neuter-verified |
| CLAUDE.md is at or under its new byte budget (target ≤ 70 KB) | met | 60,567 bytes, longest line 1,160 bytes, pinned by `claude-md-budget.test.js`. Its `docs/` pointers are checked by `claude-md-links.test.js` (squawk 0277). See the caveat below |

**Still open: the drag.** The real OS drag of a PDF onto the window (`local-pdf` step 12) was not walked. WSLg completes no cross-application drag. The operator will test it on Windows after the next release and report any issues.

**Caveat on the CLAUDE.md criterion.** "No fact lost" was a mechanical sentence audit, 826 sentences with zero losses. It proves nothing about the quality of what the docs now hold:
- the moved text was not merged with what the receiving docs already said, and the duplicates were removed only afterwards (squawk 0278);
- CLAUDE.md still states some invariants as paragraph-long lines.

The byte budget is a proxy for readability, not a measure of it. The operator kept the 70 KB cap "for now".

### Overall Outcome
Both Action Required clusters from the 2026-12-19 inspection are resolved:
- navigation and local-PDF hardening: findings #1, #2, #3 and #30;
- CLAUDE.md slimming: findings #55–#58, #5 and #71, plus squawk 0248.

The prerequisite Electron 45.8.2 bump (squawk 0252, PR #340) landed first. Its full re-run list ran with no regression from the bump: the store suite, the four live specs, and the TLS posture script and spec. One exception: `tls-pq-posture` was **partial**. Every key-exchange row passed, but steps 6 and 8 need a replacement host for the classical (P-256) case. Squawk 0252's Verification records the runs.

The follow-up squawks from both flight debriefs (0273–0278) were completed in one turnaround (#345) before this revision. The outcome was the right goal throughout.

## Flight Summary
| Flight | Status | Key Outcome |
|--------|--------|-------------|
| 01 Navigation and Local-PDF Hardening | completed (#342) | `unload-guard.js` (322 lines), `partition-in-use.js` (44), `local-pdf-tab.js` (112). 8,066 unit tests pass. Three behavior specs are green |
| 02 CLAUDE.md Slimming | completed (#343, re-landed as #344) | CLAUDE.md went from 139 KB to 60.6 KB. Five new docs and a byte-budget test |

**Pattern across the two flights.** The code flight went smoothly once its two high-risk legs had been through design review. The documentation flight went smoothly once its oversized leg was split. Both had their main risk caught before implementation, not after.

## Architecture

The Architect's assessment: the architecture **improved** overall, but the composition root is under pressure.

- **Gains.**
  - Two duplicate partition predicates are now one.
  - The local-PDF tab code has its own module.
  - The unload guard follows the house style: Electron-free, with its dependencies injected.
  - Fail-closed wiring, single call sites, source-scan pins and stated residuals recur in both flights.
- **Pressure.**
  - `main.js` grew by 83 lines and `guest-wiring.js` by 35.
  - Each new "who must be told" consumer adds one more manual fan-out in `main.js`; `composedTabInactive` is the second composed callback on `onTabLeftFront`.
  - Engine threading now carries three values at both production `createEngine` sites: `markScripted`, `injectedInput` and `noteAutomationVerb`.
- **Inconsistency to reconcile: two "who initiated this?" mechanisms.** These are near-duplicates with different lifetimes and semantics:

  | Mechanism | Lifetime |
  |---|---|
  | Download policy's operator-navigation mark (`download-markers.js`) | 30 s |
  | Unload guard's pending record | 3 s, single-use, plus a 5 s bypass |

  The next navigation flight should **unify them or state why both are needed**. Just "reusing" one would not settle it. Both are fed from `runNavigateVerb`, which also drives the local-PDF re-arm. Extract that path from `register-tab-ipc.js` before a third consumer arrives.
- **Tests.** About 75% of Flight 1's diff is tests, many of them source-scan pins. They are brittle against refactors, which is why the neuter-verification discipline matters.

## What Went Well
- **The autonomy level was right.** The operator judged it right for maintenance work: design calls made and recorded by the FD, with the operator at merges and hands-on checks.
- **Risk was caught before implementation.** Design reviews of Flight 1's two high-risk legs produced 20 amendments and no second cycle. Splitting Flight 2's leg 02 before it went in-flight made the documentation move reviewable.
- **Probe before build.** `will-prevent-unload` was re-measured on the shipping Electron 45.8.2 before the guard was written. The planned fallback, if 45.8.2 had behaved differently, was not needed.
- **Live specs at flight end.** These ran in batch mode, with one Executor turn and then one independent Validator. They kept the separation between the agent that acts and the agent that judges, and they found a real spec gap: the popup case, now step 8c.
- **The hands-on model works.** Agents ran the specs, and the operator did a short hands-on pass at the end on an instance stood up for them. The operator wants to keep this model.
- **Isolation held.** A mandatory `HOME`/`XDG_CONFIG_HOME` launch guard was used on every live launch after an earlier escape. The operator's real dev-profile `app.db` was untouched across every launch.

## What Could Be Improved
- **Stacked pull requests.** Flight 2's PR was stacked on Flight 1's branch because both edited CLAUDE.md. The operator merged #342, then #343 twenty-seven seconds later. #342's branch had not been deleted, so GitHub had not retargeted #343, and it merged into the already-merged Flight 1 branch instead of `main`. Re-landing it took a cherry-pick PR (#344). The operator named this as the main confusion of the mission. **Lesson: don't stack.** When two flights touch the same file, land the first before branching the second. If stacking is unavoidable, retarget the second PR to `main` yourself right after the first merges.
- **Hands-on directions.** Two of the FD's directions were wrong:
  - **Back from a fresh tab:** the Back check began on a new tab opened straight onto the guarded page, which has no history, so Back was disabled.
  - **The download check:** it told the operator to read an address that the downloads page does not show. The FD read the stored record instead.

  **Lesson:** walk each hands-on direction against the real UI before handing it over. State the setup the check needs (a history entry first), and say where each value can actually be seen.
- **The debrief process was skipped at first.** The FD wrote this debrief directly instead of running the skill, and did not mention it until the operator asked. Under an autonomous instruction, "complete the mission" includes running the debrief skills, not writing their output by hand.
- **Leg sizing for documentation moves.** Size a move leg by how much text the Developer must hold, about 30 KB or less per leg for this project, not by how many decisions it carries.
- **Suite wall clock.** `npm test` took 13.5 s for 8,073 tests, against 8.9 s for 7,382 in the earlier baseline: the time rose about 50% while the test count rose about 9%. That points to a few heavy files, not volume. Likely suspects are source-scan and wiring tests that read and regex `main.js` and `guest-wiring.js` repeatedly.
  - **Action:** profile with `--test-reporter=spec` to find the slowest ten files.
  - **Owner:** the next maintenance inspection.
  - **Threshold:** investigate if the suite still takes more than 12 s on a quiet host.

## Lessons Learned
- **Technical.** A synchronous Electron event tied to a user's verb is best answered from a per-tab, single-use, short-lived record of who asked. Without one, main cannot tell the operator from a page.
- **Technical.** One predicate enforced at every point it guards shortens both the list of residuals and the list of pins.
- **Process.** A doc-slimming flight is safe when it moves text verbatim and audits mechanically. Merging with the destination's existing text is a separate step, and it needs its own audit.
- **Process.** A rule-sheet CLAUDE.md needs a budget test plus a link test. New reference text lands in `docs/`.
- **Conventions to establish.**
  - Write a project-wide global-hook threading checklist in `docs/architecture.md`, not only in the crew file. It covers both `createEngine` sites, `load-site-inventory`, and handler ordering.
  - Agree a ratchet policy for the CLAUDE.md budget whenever the operator next revisits the cap.

## Methodology Feedback

All observations below were made on mission-control 1.2.6. The flight debriefs already record them, so a later service-report sweep should count each occurrence once.

1. **Maintenance flights scaffolded `ready` can hide design decisions.**
   - **What the methodology did:** `routine-maintenance` Phase 8b scaffolds flights as `ready`, with no Pre-Flight design decisions.
   - **What happened:** Flight 1's findings needed two real decisions (how to answer `beforeunload` per caller; refuse vs deny on popup). They surfaced as Open Questions and were settled in leg design review, at a cost of 20 amendments across two legs.
   - **Recurrence:** 1 of 2 flights (Flight 1).
   - **Destination:** methodology observation.
2. **No batch mode for behavior tests, and no autonomous path for a hands-on leg.**
   - **What the methodology did:** `behavior-test` Phase 4 assumes per-checkpoint re-spawns. `agentic-workflow` 2b assumes an operator walks hands-on legs inline.
   - **What happened:** the FD improvised. Batch Executor then Validator ran three specs; the by-eye items went to the operator at the end.
   - **Cost:** no wrong verdicts. About 30 agent spawns were saved. A missing spec row (8c) was added and its popup-close step fixed mid-run.
   - **Operator judgement:** keep this model.
   - **Recurrence:** 1 of 2 flights (Flight 1).
   - **Destination:** methodology observation.
3. **Leg sizing guidance omits context volume for move legs.**
   - **What the methodology did:** `agentic-workflow` 2a says "size for decisions and risk, not effort". A pure move leg has no decisions, so it was sized as one leg.
   - **What happened:** 55 KB of moves exceeded one Developer's context, and the leg was split before it went in-flight, leaving one duplicated spec.
   - **Recurrence:** 1 of 2 flights (Flight 2).
   - **Destination:** methodology observation.
4. **Stacked flight PRs are not covered.**
   - **What the methodology did:** `agentic-workflow`'s PR lifecycle assumes each flight PR targets `main`.
   - **What happened:** two flights edited the same file and were run back to back under one autonomous instruction. The second flight's PR was stacked and merged into the wrong base.
   - **Cost:** a cherry-pick re-land (#344), and the debriefs briefly missing from `main`.
   - **Recurrence:** 1 of 2 flights (Flight 2).
   - **Destination:** methodology observation. The cost was observable, and the gap reproduces whenever two flights of one mission touch the same file and run without a merge between them.
5. **Global-hook threading sites.**
   - **What happened:** the leg template has no checklist of threading sites. Flight 1's leg drafts missed both `createEngine` sites and the `load-site-inventory` re-key, and design review caught them.
   - **Recurrence:** 1 of 2 flights (Flight 1).
   - **Destination:** local fix, in this project's own docs (`docs/architecture.md`), with a pointer from the crew file.
6. **Debrief skills under an autonomous instruction.**
   - **What happened:** the FD wrote the mission debrief instead of running the skill.
   - **Why not a methodology observation:** the skill was available and its trigger was clear; the miss was the FD's, not the methodology's.
   - **Destination:** local lesson.

## Action Items
- [ ] **Operator: Windows drag.** Test the real OS drag (`local-pdf` step 12) on Windows after the next release, and report any issues.
- [ ] **Next navigation flight.** Unify the operator-navigation mark and the unload guard's record, or state why both stay. Extract `runNavigateVerb` from `register-tab-ipc.js` first.
- [ ] **Local fix: threading checklist.** Write the global-hook threading checklist in `docs/architecture.md`, and point to it from `.flightops/agent-crews/leg-execution.md`.
- [ ] **Next maintenance inspection: suite time.** Profile `npm test` per file, and investigate if it still takes more than 12 s on a quiet host.
- [ ] **`tls-pq-posture` steps 6 and 8.** Pick a new P-256-keyed target host before Chromium 164, when deferred squawk 0250 comes due. `www.google.com` no longer serves one (squawk 0252, Verification).
- [ ] **Process: no stacking.** No stacked flight PRs. Land the first flight before branching the second, or retarget by hand at merge.
- [ ] **Process: hands-on directions.** Walk each one against the real UI before handing it to the operator.
- [x] Squawks 0273–0278 (spec tightening, the real popup-registry test, the CLAUDE.md link check, docs de-duplication): completed in #345.
- [x] CLAUDE.md byte budget: the operator kept 70 KB for now.
- [x] `goldfinch-dev` MCP server: removed from the project's local configuration at the operator's request. It is no longer used.
