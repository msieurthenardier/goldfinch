# Flight Debrief: Chrome-like Tab between the toolbar and the page

**Date**: 2026-12-10
**Flight**: [Chrome-like Tab between the toolbar and the page](flight.md) (sortie 11, no parent mission)
**Status**: landed (marked `completed` by the operator after this debrief, 2026-12-10)
**Duration**: 2026-12-10 - 2026-12-10 (planned, executed, walked and debriefed in one day)
**Legs Completed**: 3 of 3 (`keyboard-focus-census`, `tab-cycle`, `hat-and-alignment`)
**Plugin version**: mission-control 1.2.6

## Outcome Assessment

### Objectives Achieved
Tab and Shift+Tab now move the keyboard between the toolbar and the page in both directions, as in Chrome:
- The page → chrome handoff focuses the chrome view before sending (`register-browser-ipc.js` `guest-tab-boundary`). This was the root cause of the reported bug.
- Chrome → page entry is new: the pure planner `src/shared/tab-cycle.js` plus the `tab-focus-guest` edge argument.
- An open side panel follows the page in the cycle.
- HTML fullscreen wraps Tab inside the page.
- The window controls left the Tab order.
- The window census gained `keyboardFocus`, the first observable that says which view actually holds the keyboard.

The HAT walk (11 steps, operator, real keyboard) passed. Step 8 found a defect that automation could not see: after a failed typed navigation, no view held the keyboard. It took two fixes (`src/main/reclaim-chrome-focus.js`).

### Charter Criteria (sortie)

| Criterion | Assessment |
|---|---|
| Page → toolbar both directions, confirmed by a person | **Met**: HAT steps 2-3; behavior rows 6/19 went `'tab'` → `'chrome'` in about 3 ms. |
| Toolbar → page both directions, confirmed by a person | **Met**: HAT steps 4-5; behavior rows 16-18. |
| Never lands on Minimize, Maximize or Close; all still work with the mouse | **Met**: HAT steps 4 and 6; unit pin `window-controls-tab-order.test.js`. |
| No case leaves focus stranded, and the re-authored spec passes with a person-checked row | **Met, with caveats.** Internal page, welcome, fullscreen and load failure were walked by hand (step 8 after two fixes). The **crash** panel's reclaim is unit-tested only. Spec row 26 (failed typed navigation) was added after the 25/25 run and has **not** run under the Witnessed pattern. Row 25(b) was observed by the operator. |

### Checkpoints
All checkpoints in `flight.md` are ticked except "Code merged". The PR is #325, ready for review.

## What Went Well
- **The premise measurement came first, with a divert rule (DD7).** Leg 1 measured `webContents.isFocused()` settle time (≤ 2 ms) and reproduced the red reading before any fix. The census field then diagnosed the HAT failure.
- **Ordering probe at the edge (leg 2 AC12, 10/10).** It showed DD4's mitigation was unnecessary before anyone built it.
- **The design reviews earned their keep.**
  - The Architect's review found two high issues: the refused-entry fallback, and the hang-notice slot.
  - The leg-2 review produced ruling M1: the page is a slot again after Wait.
- **DD8 ("the HAT signal is where typed text lands") and the `[by-eye]` row 25(b) were the right call.** The charter's "confirmed by a person with a real keyboard" wording caught what 25 automated rows could not.
- **The HAT fix loop worked as designed.**
  - Each step-8 fix was a fix-not-feature call, made by a Developer.
  - Each fix was independently reviewed (`[HANDOFF:confirmed]` ×2), re-measured on the HAT instance, and re-walked.
  - A live census watcher plus `GOLDFINCH_FOCUS_TRACE` turned "Tab does nothing" into a timeline. The trace confirmed the second diagnosis directly: `did-fail-load reclaimed was-nobody`.
- **Discipline held.**
  - `renderer.js` was untouched (budget 1448).
  - The planner/actuator split was respected.
  - The IPC edge argument is type-checked before comparing.
  - Gates ran on the staged tree at every commit.

## What Could Be Improved

### Process
- **The stranded-keyboard-after-takeover defect was in the charter's own criterion 4 but in no design decision.**
  - DD3 treated load-failure and crash tabs as a planner case (`pageSlot()` false) and assumed the chrome already held the keyboard.
  - The repo's history pointed straight at the risk. `guest-wiring.js`'s `did-fail-load` block still carries the Mission 20 F2 (#216, DD12) note that focus reasserts there lose a race against a steal a few ms later.
  - A design-time read of that note would have predicted that one hook at `did-fail-load` is not enough. That is exactly why step 8 took two fixes.
  - (Architect, Critical.)
- **The behavior run passed 25/25 with the defect present.**
  - The load-failure and welcome rows test Tab from a state where the chrome already holds the keyboard.
  - Injected input (`pressKey`/`typeText` → `sendInputEvent`) targets a view directly, so it never goes through OS focus.
  - The Developer's own scratch instance, which was not OS-focused by a person, never reproduced the steal in 12 trials.
  - A passing run said nothing about step 8.
- **DD3 carried four rulings** (Architect issues 1-3 and M1). It was really three decisions: the planner, the page-slot predicate, and the refusal-fallback contract. M1 landed as an amendment beside it rather than inside it.

### Technical
- **The reclaim is a sound patch over an unstated invariant.** It is called from five event sites (`did-fail-load`, crash, `did-navigate`, guest `focus`, sheet hide), each added when a symptom appeared. The invariant is: whatever hides the view holding the keyboard must hand the keyboard to a visible view. That invariant belongs at the one hide site, `applyGuestVisibility`. A sixth takeover state would need a sixth call.
- **`win.isFocused()` gates the reclaim.** CLAUDE.md says the call is unreliable on WSLg; the save prompt is fed from blur/focus events only for that reason. A false `false` is a silent `window-not-focused` refusal, which is the stranded keyboard again. It held on the operator's rig, but the codebase now disagrees with itself.
- **The guest `focus` trigger has never been seen to fire.** It assumes a hidden view's webContents emits `focus`, which has not been measured. The only reclaim seen in a trace came from `did-fail-load`.
- **Unexplained reading.** Right after a relaunch that restored a failing tab, the census read `keyboardFocus` `'tab'` once while that tab was taken over, with no `guest-focus` trace line. It is consistent with a hidden guest holding `isFocused()` true without emitting `focus`, but that is not verified.
- **`keyboardFocusOf` is now load-bearing for a main-side decision**, not just observation. Its `'tab'` means any of the window's guests, not necessarily the active one; the census doc does not say so.

### Documentation
- CLAUDE.md's unobservable-surfaces list and its spec-authoring rule do not name **"OS keyboard focus after a native view is hidden or shown, under real input"** as something injected input cannot exercise.
- CLAUDE.md has the focus-then-send rule but not its main-side corollary: DOM `.focus()` in the chrome never moves OS focus, and a hide must hand the keyboard over.

## Test Metrics
Full `npm test`, one run, this branch:
- 7642 tests in 26 suites: 7637 pass, 0 fail, 1 skipped, 4 todo.
- Runner 11.10 s; wall 12.1 s (user 78.5 s, sys 18.9 s).
- No flakes seen in one run.
- The 4 todo are the known save-moment corpus cases.
- The 1 skipped is environmental and not from this flight: `release state jq expression …  # SKIP jq not installed`. Earlier debriefs recorded 0 skipped on a host with `jq`.
- The slowest files are unchanged: `vault-compromise-rotate` 3.75 s, `vault-context` 3.30 s, `vault-txn` 3.18 s.
- This flight's test files cost about 0.06-0.08 s each.

| Flight | Tests | Runner / wall |
|---|---|---|
| Sortie 08 | 6348 | 8.16 s |
| Mission 23 F3 | 7254 | wall 10.0 s |
| Sortie 09 | 7305 | 9.2 s |
| Sortie 10 | 7323 | 8.96 s |
| **Sortie 11** | **7642** | **11.10 s (wall 12.1 s)** |

Against sortie 10 that is +319 tests and +2.1 s on the runner, the slowest reading since the sortie 06 timer leak. The tests this flight added are cheap, and the diff has no real-timer or spawning file. Host noise on WSL2 (as sorties 03 and 08 saw) is the likeliest cause. Re-measure on a quiet host before calling it a new band. No test was made redundant; leg 1 re-targeted two pins rather than adding suites.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|---|---|---|
| DD3 amended mid-flight (ruling M1: `pageSlot` false only while the hang notice shows) | Leg-2 design review found the original text silent on "after Wait" | Yes: fold rulings into the DD text as "amended", keeping the original |
| Leg 3 (HAT) became a fix leg: two code fixes, two reviews, a new module, a new trace flag | Real OS focus after a takeover was never designed for | Yes: plan HAT legs with an explicit fix budget |
| Fix 1 guarded on "an overlay is open"; fix 2 guarded on "an overlay holds the keyboard" (`keyboardFocusOf`) | The `noFocus` suggestions sheet was still open when an unsafe port failed instantly | Yes: guard focus decisions on who holds the keyboard, never on what is open |
| Spec row 26 added after the run and verified by a census probe, not by the Witnessed pattern | Found in the HAT; the walk came first | No: owe a Witnessed run |
| Operator ruling: the address bar would be an acceptable landing after any failed typed Enter; the Developer kept the heading | No renderer change needed for the heading; the main-side reclaim was needed either way | No |

## Key Learnings
- **Injected input cannot see OS-focus races.** `sendInputEvent` delivers to a view whether or not it holds the keyboard, and an off-screen window never suffers the steal. Any leg that hides or shows a native view needs a real-keyboard HAT step planned from the start, plus a census row that can fail.
- **A view's DOM `activeElement` is not keyboard focus, and neither is "a menu is open".** The decisive read is `webContents.isFocused()` per view (`keyboardFocus`).
- **Read the history before re-adding a mechanism that was removed.** The #216 note described exactly the race the reclaim had to fight.

## Methodology Observations
- **Flight skill, design phase (plugin 1.2.6): no prompt to turn charter criteria into design decisions.**
  - What happened: criterion 4 ("no case leaves focus stranded — a load-failure or crash panel…") was satisfied at design time by a planner predicate (DD3 `pageSlot`). Nothing asked "what restores focus when the state is entered", and no DD covered it.
  - Expected: each charter criterion maps to at least one DD or AC that can fail, and the Architect review checks that mapping.
  - Cost: the defect was found only in the HAT, took two fix cycles and two extra reviews, and the flight's leg 3 grew from a walk into a fix leg.
- **Behavior-test skill, authoring (plugin 1.2.6): no rule against a "pass" by an apparatus that cannot exercise the row's real mechanism.**
  - What happened: rows that verify "Tab from a panel state" passed because the apparatus injects input into the view directly. The spec said so for row 25 (marked `[by-eye]`) but not for the load-failure rows.
  - Expected: the authoring guide's testability check asks, per row, whether the apparatus delivers input the way a user does (OS focus included), and pre-marks the row `[by-eye]` when it does not.
  - Cost: a 25/25 pass coexisted with a charter-criterion defect.
- **Agentic-workflow, HAT legs (plugin 1.2.6): the fix-inline protocol works, but a HAT that finds a design-level gap has no sizing guard.**
  - What happened: leg 3 absorbed a new module with five triggers. It stayed reviewed, but the Architect only saw it at the debrief.
  - Expected: a HAT fix that adds a module or a cross-cutting invariant triggers a short Architect look before the commit (the multi-surface trigger fired only on "more than one page/surface").
  - Cost: the scattered five-hook shape reached `main`'s PR rather than being centralised.

## Recommendations
1. **Centralise the reclaim at the hide site.**
   - Call it from `applyGuestVisibility` (or route every takeover hide through one helper) and keep only the late-steal hooks.
   - Pin the trigger set with one source-scan test.
   - Add the main-side corollary of focus-then-send to CLAUDE.md, so a future takeover state cannot skip it.
2. **Replace the `win.isFocused()` gate** with the event-fed window-focus state the save prompt uses, or document the WSLg exception where the reclaim is described.
3. **Prove or delete the guest `focus` trigger.** Run `GOLDFINCH_FOCUS_TRACE=1` on a hidden taken-over guest and on a relaunch that restores a failing tab (the unexplained `'tab'` reading).
4. **Run `chrome-guest-keyboard-nav` again under the Witnessed pattern** to cover row 26.
5. **Add "OS keyboard focus after a native view hide/show, under real input" to CLAUDE.md's unobservable-surfaces list and spec-authoring rule.**

## Action Items
- [ ] Re-run `/mission-control:behavior-test chrome-guest-keyboard-nav` (row 26 owed)
- [ ] Squawk 0239 (first-keystroke sheet focus steal): triage next in this area. It shares the `keyboardFocus` observable and the native-view focus-steal family with the reclaim.
- [ ] Next flight touching focus/takeover: recommendations 1-3 (design work, not squawks)
- [ ] CLAUDE.md: the unobservable-surfaces entry and the focus-then-send corollary (recommendation 5)
- [ ] Re-measure suite wall-clock on a quiet host (11.1 s vs 9.0 s for sortie 10)

Squawk candidates offered at the debrief (the two CLAUDE.md lines, and proving or deleting the guest `focus` trigger) were not selected by the operator; they stay as action items above. Routine maintenance: one sortie completed since the 2026-11-18 inspection, so none is due.
