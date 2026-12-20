# Flight Debrief: Navigation and Local-PDF Hardening

**Date**: 2026-12-20
**Flight**: [Navigation and Local-PDF Hardening](flight.md)
**Status**: landed
**Duration**: 2026-12-19 - 2026-12-20
**Legs Completed**: 4 of 4 planned autonomous legs. The optional `hat-and-alignment` leg was replaced by Flight Director-run behavior specs; its by-eye items go to the operator's HAT.
**Plugin version**: mission-control 1.2.6

## Outcome Assessment

### Objectives Achieved
- **Finding #2: a `beforeunload` guard no longer traps the operator.**
  - One `will-prevent-unload` listener per web tab, built on `src/main/unload-guard.js`.
  - The operator's Back, Forward, Reload, hard reload and address-bar navigation raise one async Leave/Stay dialog and replay the verb on Leave.
  - Automation proceeds with no dialog.
  - A navigation the page starts itself keeps today's behaviour, and is traced.
  - Re-measured on Electron 45.8.2. The re-measure is on the bump list.
- **Finding #1: one partition predicate.** `partition-in-use.js` replaces `isPartitionLive` and `isPartitionInUse`. Create, re-arm, serve and Retry all refuse while another tab or popup shares the burner.
- **Finding #3: no token in download records.** `recordUrlFor` writes `goldfinch-file:`, and old stored records are rewritten once at load.
- **Finding #30: local-PDF code extracted.** It moves out of `register-tab-ipc.js` (1750 → 1689 lines) into `local-pdf-tab.js`. The `rearm(` pin moves with it, and a companion pin limits `rearmFor` to the four chrome verbs.
- **Tests and live runs.**
  - `npm test`: 8066 pass, 0 fail. The 1 skip is `stable-tag-check.test.js`'s conditional `{ skip }`, which pre-dates the flight. There are 4 todo.
  - Live runs:
    - `beforeunload-navigation` (new): 5/5 judged, step 8 HAT.
    - `local-pdf`: 12/12 judged, including new step 8c, the popup-then-Back case. Steps 7 and 12 HAT.
    - `web-compat-pdf`: 18/18.

### Mission Criteria Advanced
All four Flight 1 criteria of Mission 27 are met: #2, #1, #3 and #30. The mission's two open questions are resolved:
- automation proceeds past a guard (DR2);
- refuse at re-arm and at serve (PR1).

The CLAUDE.md `beforeunload` sentence is corrected.

## What Went Well
- **The leg design reviews carried the flight.**
  - Leg 01 took eleven amendments (A1–A11) and leg 02 took nine (B1–B9).
  - They caught three things the leg drafts missed:
    - the `load-site-inventory` re-key;
    - the three-part `engine.js` threading;
    - the popup id field (`popupWcId`).
  - All of these would have failed at implementation or review. No second review cycle was needed.
- **Probe before build.**
  - Leg 01 re-measured `will-prevent-unload` on the shipping binary (45.8.2) before writing the guard:
    - the event order;
    - once per attempt with a guarded subframe;
    - `preventDefault` proceeds.
  - The Divert condition did not fire.
- **Reuse of an earlier lesson.** The reveal gate's stranding rules went straight into the unload guard: async only, one per window, 60 s abort, and abort on window close, commit or `tabInactive`. Composing `tabInactive` in `main.js` avoided six call-site edits.
- **Live runs found a real spec gap.** The FD authored `local-pdf` step 8c during the run, because the flight's Verification said "unit and live" and no row exercised a popup sharing the burner. It passed. Its first attempt also produced a finding: `window.open('', name)` from the 404 document opens a new TAB, not the named popup.
- **Isolation held.** Every launch went through the mandatory `HOME`/`XDG_CONFIG_HOME` guard. The operator's real dev-profile `app.db` mtime was unchanged across three live runs and five app launches.

## What Could Be Improved

### Process
- **Pre-flight decisions.** The flight listed its two design questions (operator dialog vs automation; re-arm vs popup) as Open Questions, with Design Decisions "N/A". The leg design review answered them instead. That worked only because the review was strong. Maintenance flights that touch a shared mechanism should settle those calls before flight.
- **Global-hook legs need a site checklist.** Most of A1–A11 were the sites a new hook must be threaded through:
  - both `createEngine` sites;
  - `load-site-inventory`;
  - the order relative to existing `did-navigate` / `did-stop-loading` handlers.

  A short checklist in the leg template would have caught them at draft.
- **The test-count baseline was ambiguous.** The leg 01 log line said "+47" by subtracting a pass baseline (8007) from a total (8054). The real figure is +42, now corrected. Record whether a baseline is pass or total.

### Technical
- **Three "who asked" stores now overlap:**

  | Store | Window |
  |---|---|
  | operator-navigation marks | 30 s |
  | the unload guard's pending record | 3 s, plus a 5 s bypass |
  | reveal-gate document marks | — |

  The next navigation flight should reuse the unload guard's record rather than add a fourth.
- **The navigation verb path is still in `register-tab-ipc.js`.** `runNavigateVerb` and its helpers sit in a 1689-line file, and `main.js` is 2545 lines. Extracting the navigation path is the natural next step after leg 04.
- **Engine threading keeps growing.** Three things are now threaded at both production `createEngine` sites, each grep-pinned: `markScripted`, `injectedInput` and `noteAutomationVerb`. A single deps object would reduce the surface.
- **Accepted residuals:**
  - workers are not counted by the partition predicate;
  - a page-initiated navigation is still cancelled silently;
  - a dialog that loses modality blocks that tab's navigation for at most 60 s;
  - the mime-handler contents exclusion was reasoned from code, not measured.

### Documentation
- The 8c popup-close action was wrong in the spec. It is fixed in this flight's commit.
- The Validators left spec-quality notes on all three specs. They are logged as squawks (Action Items).

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|-----------|--------|--------------|
| `hat-and-alignment` leg not created; the FD ran the three behavior specs at flight end | The autonomous instruction left no operator to walk a HAT leg. The specs are the automatable half; the by-eye half goes to the operator | Yes, for autonomous runs: run the specs at flight end and list the by-eye items in the PR |
| Batch mode for behavior runs: the Executor does all steps, then one Validator judges from files plus fresh observations | Re-spawning per checkpoint for 18 rows costs far more than it buys | Yes, when the app can stay running for the Validator. Keep the evidence-for-pass rule |
| Spec row 8c authored mid-run | No live row covered the flight's popup case | Yes: check that a flight's "live" verification has a spec row before the run |
| `committed(wcId)` added after review | The review noted an unused Leave bypass could linger 5 s | No, a one-off |
| Leg 02 popup test uses the fixture's fake popup registry (B8 asked for the real one) | The fixture had no real registry handy | No. Logged as a squawk |

## Key Learnings
- **A synchronous Electron event is a capability question.** Before answering it, ask who triggered the action. The per-tab, single-use, short-TTL "who asked" record (the operator verb records, automation records, no record → today's behaviour) is a reusable pattern for any native confirmation tied to a verb.
- **One predicate, enforced at every point it guards**, makes the residual statement shorter and the pins simpler. Here: create, re-arm, serve and Retry.
- **Moving a pin's file target is fine when it keeps its intent and is neuter-verified.** The FD signs off the move explicitly in the flight log.

## Methodology Observations
1. **Open Questions in a scaffolded maintenance flight became design decisions in leg review** (`routine-maintenance` Phase 8b, then `agentic-workflow` 2a/2b, plugin 1.2.6).
   - **What happened:** Phase 8 scaffolds maintenance flights as `ready` with "no design decisions". This flight's findings needed two real decisions: how to answer a `beforeunload` for each caller class, and refusing vs denying the popup. They arrived as Open Questions and were decided at leg design review.
   - **Expected:** a finding that needs a design call is flagged at scaffold time.
   - **Cost:** the two high-risk legs carried design work into review, giving 20 amendments.
2. **The behavior-test skill assumes per-checkpoint pipelining** (`behavior-test` Phase 4, plugin 1.2.6).
   - **What happened:** for 12–18 row specs against a stateful desktop app, the FD ran batch mode instead: one Executor turn, then one Validator. The skill text has no batch mode.
   - **Cost:** none in verdict quality. Saved roughly 30 agent spawns across three specs.
   - **The trade:** a failing step is found only after the whole batch.
3. **`agentic-workflow` has no step for live specs at flight end when the HAT leg is optional and the run is autonomous** (Phase 2b "Interactive/HAT legs", plugin 1.2.6).
   - **What happened:** the FD improvised: ran the specs, then listed the by-eye items in the PR.
   - **Expected:** a stated path for autonomous runs.

## Recommendations
1. Reuse the unload guard's "who asked" record in the next navigation-related flight, then extract the navigation verb path from `register-tab-ipc.js` into its own module.
2. Add a global-hook site checklist to the leg design template. The project crew file is the place, since it is not plugin-synced.
3. The operator walks the three HAT items: the Leave/Stay dialog, the `local-pdf` viewer Save (step 7) and a real OS drag (step 12).

## Action Items
- [ ] Operator HAT: `beforeunload-navigation` step 8 (the dialog by eye, Leave replays, Stay keeps the page, a 60 s timeout closes it as Stay), and `local-pdf` steps 7 and 12.
- [ ] Squawk 0273: apply the Validator's notes to `beforeunload-navigation`:
  - prove "no dialog" by more than the trace;
  - assert the `__loadId` change;
  - take a per-step trace baseline.
- [ ] Squawk 0274: apply the Validator's notes to `local-pdf`:
  - step 8's expected empty census title;
  - confirm the panel is open before reading;
  - a command for step 11's process check.
- [ ] Squawk 0275: apply the Validator's notes to `web-compat-pdf`:
  - step 10b's expected `ERR_FAILED (-2)`;
  - concrete observables for steps 3 and 9;
  - a positive refusal observable for step 14;
  - per-step download counts.
- [ ] Squawk 0276: drive the partition predicate's popup case through the real popup registry, not the fixture fake (leg 02 B8).
- [ ] Next navigation flight: one "who asked" store; extract `runNavigateVerb`.
