# Mission Debrief: Maintenance

**Date**: 2026-12-20
**Mission**: [Maintenance](mission.md)
**Status**: completed
**Duration**: 2026-12-19 - 2026-12-20
**Flights Completed**: 2 of 2
**Plugin version**: mission-control 1.2.6

The operator asked for the mission to be completed autonomously. The Flight Director made the design rulings, recorded in each flight log, and wrote this debrief from the two flight debriefs and their crew input. The operator merges the PRs:
- #342 (Flight 1);
- #343 (Flight 2), stacked on #342.

## Outcome Assessment

### Success Criteria Results
| Criterion | Status | Notes |
|-----------|--------|-------|
| A page's `beforeunload` guard can no longer silently trap the operator's navigation | met | Operator verbs: async Leave/Stay dialog with a replay. Automation proceeds. Page-initiated navigation is unchanged and traced. The dialog itself is a HAT item, not yet walked |
| A local-PDF token is never live while another contents shares its partition | met | One predicate covers create, re-arm, serve and Retry. Proven by unit tests and live (`local-pdf` step 8c) |
| No local-PDF token reaches the download record | met | `recordUrlFor`, plus a one-time rewrite of old records at load. The viewer's Save by eye is a HAT item |
| `register-tab-ipc.js` no longer owns the local-PDF create branch and re-arm | met | Now in `local-pdf-tab.js`, with the pins moved and neuter-verified |
| CLAUDE.md is at or under its new byte budget (target ≤ 70 KB) | met | 60,567 bytes, longest line 1,160 bytes. Pinned by `claude-md-budget.test.js`. No fact lost (826-sentence audit) |

### Overall Outcome
Both Action Required clusters from the 2026-12-19 inspection are resolved.
- **Navigation and local-PDF hardening:** findings #1, #2, #3 and #30.
- **CLAUDE.md slimming:** findings #55–#58, #5 and #71, plus squawk 0248.

The prerequisite Electron 45.8.2 bump (squawk 0252) landed first, as planned.

## Flight Summary
| Flight | Status | Key Outcome |
|--------|--------|-------------|
| 01 Navigation and Local-PDF Hardening | completed (PR #342) | `unload-guard.js`, `partition-in-use.js`, `local-pdf-tab.js`. 8066 tests pass. Three behavior specs green |
| 02 CLAUDE.md Slimming | completed (PR #343, stacked) | CLAUDE.md shrank from 139 KB to 60.6 KB. Five new docs and a byte-budget test |

## What Went Well
- **Design reviews on high-risk legs.** In Flight 1 they turned two thin legs into buildable ones (20 amendments) with no second cycle.
- **Probing before building.** `will-prevent-unload` was re-measured on the shipping Electron before the guard was written.
- **Behavior specs run at flight end.** Run in batch mode, they found a real spec gap (the popup case) while keeping the Witnessed separation.
- **Isolation for live runs.** A mandatory launch guard was used for every live run, after an earlier escape. The operator's real dev profile was untouched across eight app launches.
- **Mechanical no-loss auditing** made a 78 KB documentation move reviewable.

## What Could Be Improved
- **Design calls at scaffold time.** The maintenance scaffold marked Flight 1 "no design decisions", but its findings needed two. These should be raised when the flight is scaffolded.
- **Leg sizing for documentation moves.** Size by the volume a Developer must hold. Flight 2's leg 02 had to be split.
- **Moved text not merged into existing docs.** Moved text was not reconciled with what the receiving docs already said, so the docs now carry duplicates (squawk 0278).
- **Suite wall clock rising.** It rose to 13.5 s, while the test count rose only about 9%. Re-measure on a quiet host.

## Lessons Learned
- **"Who asked" records.** A synchronous Electron event tied to a user verb is best answered from a per-tab, single-use, short-lived record of who asked. Without one, main cannot tell the operator from a page.
- **One predicate at every enforcement point** shrinks both the residual list and the pin list.
- **A rule-sheet CLAUDE.md needs a budget test** and a habit: new reference text lands in `docs/`.

## Methodology Feedback
1. **Maintenance flights scaffolded `ready` can hide design decisions.**
   - **Where:** `routine-maintenance` Phase 8b; seen in Flight 1.
   - **What happened:** two decisions surfaced as Open Questions and were settled in leg review.
   - **Destination:** methodology observation.
2. **No batch mode or autonomous-HAT path for behavior tests.**
   - **Where:** `behavior-test` Phase 4 and `agentic-workflow` 2b; seen in Flight 1.
   - **What happened:** the FD ran batch Executor, then Validator, and listed the by-eye items for the operator. It worked well.
   - **Destination:** methodology observation.
3. **Leg sizing guidance does not mention context volume for move legs.**
   - **Where:** `agentic-workflow` 2a; seen in Flight 2.
   - **Destination:** methodology observation.
4. **Global-hook threading sites.** The leg template has no checklist of these sites: both `createEngine` sites, the load-site inventory, and ordering against existing handlers.
   - **Seen in:** Flight 1.
   - **Destination:** local fix, in the project crew file's leg design notes.

## Action Items
- [ ] **Operator: merge PRs.** Merge #342, then #343. Retarget #343 to `main` if GitHub does not do it automatically.
- [ ] **Operator: HAT.**
  - `beforeunload-navigation` step 8: the Leave/Stay dialog by eye, and the Leave replay.
  - `local-pdf` steps 7 and 12: viewer Save, and a real OS drag on Windows.
- [ ] **Operator: decide on the CLAUDE.md byte budget.** Whether to ratchet it from 70,000 toward about 62,000–64,000.
- [ ] **Squawks 0273–0278.** Spec tightening ×3, the real popup-registry test, the CLAUDE.md link check, docs de-duplication.
- [ ] **Local fix: global-hook site checklist.** Add it to `.flightops/agent-crews/leg-execution.md`'s leg-design guidance.
- [ ] **Next navigation flight:** reuse the unload guard's "who asked" record, and extract `runNavigateVerb` from `register-tab-ipc.js`.
