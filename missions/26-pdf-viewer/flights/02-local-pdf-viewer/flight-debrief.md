# Flight Debrief: Goldfinch as the System PDF Viewer

**Date**: 2026-12-18
**Flight**: [Goldfinch as the System PDF Viewer](flight.md)
**Status**: completed
**Duration**: 2026-12-17 (planning, Leg 1) – 2026-12-18 (landed; commits `c8e8356`, `90627c0`, `77d142d`, `3c17471`, `57c70c9`, `e73641b`, PR #334)
**Legs Completed**: 7 of 7 (five planned autonomous legs, the HAT, and `local-pdf-history-rearm`, which was added during the HAT)
**Plugin version**: mission-control 1.2.6

## Outcome Assessment

### Objectives Achieved

A `.pdf` on the operator's machine now opens in a Goldfinch tab. It can arrive in four ways:
- the operating system hands it over ("Open with", cold launch, or a second launch);
- macOS `open-file`;
- a drop over the tabs or the toolbar.

Each file opens on its own fresh burner and is served through the `goldfinch-file` app scheme. The address is a 192-bit per-tab token, so the tab can only ever deliver that one PDF. `isSafeTabUrl` and `guardNav` are unchanged.

How the tab presents itself:
- The address bar shows the file's path, never the token.
- The privacy panel reads "Local file".
- A file glyph sits where the bookmark star would be.
- Nothing is restored after a restart, and nothing reaches a persistent jar.
- The chrome's Back, Forward and Reload return to the PDF. A page's own `history.back()` and automation's history operations do not.

Settings offers "PDFs open in Goldfinch" on Linux (`xdg-mime`) and a link to Default apps on Windows, and says where the setting is on macOS. The installers offer Goldfinch for `.pdf` and never take over the default. The Windows HAT confirmed `assoc .pdf` and the Default apps entry were unchanged after install.

Verification:
- **Behavior test** `local-pdf`: 10 of 12 steps passed live, and 2 were deferred to the HAT by design (`tests/behavior/local-pdf/runs/2026-12-18-17-00-44.md`). The Validator's 10 amendments were applied at landing.
- **Windows HAT** on the packaged installer: steps 1–10 pass, with two fixes re-verified on a rebuilt installer.
- **Unit suite**: 8,015 tests, 8,010 pass, 0 fail.
- **Two flight reviews**, both `[HANDOFF:confirmed]`: Legs 1–5, then the HAT fixes and Leg 7.

Not verified by hand, by operator decision (2026-12-18):
- the Linux packaged walk (see Mission Criteria Advanced);
- the Windows `.pdf` default after **uninstall**, which is pinned only by the NSIS `${ifNot} ${isUpdated}` structure and regex tests;
- these real drops: a text file, a folder, several files at once, the welcome panel, over a page, over a sheet, and a page-started `<input type=file>` drag;
- annotated Save on Windows, which stays a mission Known Issue.

### Mission Criteria Advanced

- **Opening a `.pdf` from the OS** — met on Windows (packaged, cold and running). Linux: the deb's association was generated (Leg 5 real artifacts), and intake was verified live on the dev build. The packaged walk was skipped. **Operator ruling at this debrief: accept the dev-build proof**; the criterion is amended in `mission.md`. macOS: built and pinned, not hand-verified (DD13).
- **Dragging a `.pdf` onto the window** — met over the toolbar and the tabs, and a non-PDF is refused (unit and synthetic tests). There is no main-side witness for a drop over a page (Leg 1), so that drop stays the page's (DD5, operator ruling). A drop on the empty tab strip does nothing on Windows: the strip is a frameless-window drag region (recorded below).
- **Throwaway session** — met: the behavior test's steps 10 and 11 show nothing is kept, and the HAT confirmed it.
- **No new reach for pages or non-PDF files** — met. DD12's named probes are green (behavior test steps 4, 5 and 8b; unit tests), and the security assessment is in the flight log. Leg 7 changed the token's lifecycle; its residuals are stated in CLAUDE.md and leg 7.
- **Default-viewer control where the OS allows it** — met on Linux (dev) and Windows (packaged), and macOS shows instructions.
- **Flight 1's `[by-eye]` carry-overs** — all three pass on Windows (HAT step 10).

## What Went Well

- **The spike leg paid for itself.** Leg 1 measured, before anything was built:
  - The scheme lowercases its host, which is why the token became hex instead of base64url.
  - There is no main-side drop witness.
  - `guardNav` refuses the scheme for pages but not for main's own loads.
  - `xdg-mime` falls back to the desktop entry.

  Each finding changed a design decision cheaply, and none surfaced later as rework.
- **Two Architect cycles at planning caught real defects.** These include the NSIS association that would have overwritten the `.pdf` default, and a typed path being normalized to `https:///…`. Both were spot-checked against the code before being applied.
- **The fix-vs-feature gate worked during the HAT.** The blank star slot was a look-and-feel FIX, built inline. Using that glyph as a file handle (drag out, save) was a FEATURE and was deferred by the operator. "Back shows an empty page" became a FEATURE on a security-sensitive lifecycle. It got its own leg, design review, live smoke and code review, and its own reviewed residuals.
- **Single funnels.** These made the leg 7 change local:
  - `chromeAddressFor`: every address pushed to the chrome, source-scan pinned.
  - `filterLaunchFiles` + `admitLaunchFile`: argv, second instance, `open-file` and drop.
  - one re-arm call site.
- **Pre-marking `[by-eye]` at authoring.** The `local-pdf` spec had no false passes; its two inconclusive steps were the ones the unobservable-surfaces list predicted.
- **Measured, not assumed, at the HAT.** The Referer from a local PDF (`None`, `Sec-Fetch-Site: cross-site`) closed a flight-review note with a number.

## What Could Be Improved

### Process

- **An operator-visible fail-closed outcome was never put to the operator.** Leg 1 measured "navigate away, then Back → empty page (the handler's 404), as designed", and the Leg 2 and Leg 3 live checks saw it again. Each time it was recorded as a safety outcome. **The operator confirmed at this debrief that the HAT was the first time they saw it.** The cost was an unplanned high-risk leg in the middle of acceptance: design review, implementation, a live-smoke finding (Chromium skips history entries created without a click), an FD ruling, code review, and a rebuilt installer. Back, Forward and Reload are ordinary actions. A planning line such as "Back to a local PDF shows an empty page; accept?" would have settled it before Leg 2.
- **The HAT step text was wrong for a frameless window.** Step 9 said "drag onto the tab strip"; the empty strip is `-webkit-app-region: drag`, and Windows swallows drops there. It cost one operator round trip before "over the tabs / address bar" was found to work.
- **Windows registry writes were verifiable only at the HAT.** The NSIS build stops at `spawn wine ENOENT` on this host. This was acceptable, but the flight's prerequisites should have said so at planning rather than discovering it in Leg 5.

### Technical

- **The token can be live during a cancelled Back** (Reviewer residual, unmeasured). If a `beforeunload` prompt cancels the chrome's Back, the re-armed token stays live until the next sweep event. It is bounded by the 192-bit token, which no page has ever been sent. Whether `did-stop-loading` fires after such a cancel was not measured.
- **Real Chromium history behaviour has no automated check.** The skip of entries created without a click is what made leg 7 scan every earlier or later entry, and it was seen only in the live smoke; unit tests use fake entries. The `local-pdf` spec's step 8b does not build such an entry. An Electron bump could change it without anything failing.
- **The session-keyed resolver** (accepted residual): `protocol.handle` reports no requesting webContents, so safety rests on three things: the create refusing a partition already in use, a fresh burner for pages opened from a burner, and suspend-on-leave.
- **State spread** (debt): `localPdfSeen` in main, the chrome's `tab.localPdf`, and the `localPdf: null` push on every later commit. It is coherent and tested, but three places must agree.
- **The blank star slot** remains on other burner and internal tabs. This predates the flight and is unchanged.

### Documentation

- **CLAUDE.md's "Local PDFs" paragraph is too long.** It runs to roughly 1,500 words in one paragraph. It is accurate, but hard to maintain, and it costs context on every session. It should move to a `docs/` page, leaving a short pointer plus the invariants that must not be broken.
- **The flight spec's design decisions still describe "revoked at `destroyed`".** Only the leg list names suspend and re-arm. This is correct per the methodology: in-flight artifacts are annotated, not rewritten. CLAUDE.md and leg 7 hold the live design.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|-----------|--------|--------------|
| Token encoding: base64url → 192-bit lowercase hex | A standard scheme lowercases its host (Leg 1 measurement) | Yes: measure host handling before choosing a token encoding for any custom scheme |
| Leg 2 split into `local-pdf-open` (main) and `local-pdf-chrome` | Leg design review: two independent surfaces and too large a leg | Yes (sizing by surface, as recommended in Flight 1's debrief) |
| DD5 narrowed to toolbar / tabs only | No main-side drop witness (Leg 1); operator's pre-made ruling | No; it is a measured outcome |
| "Revoke on leave" → "suspend on leave, re-arm on the chrome's verb, delete at destroy" (Leg 7) | Operator found Back showing an empty page at the HAT | Yes: the re-arm trigger is an operator verb, never a navigation event (`did-start-navigation` has no history flag and fires before `will-navigate`'s refusal) |
| Back/Forward scan every earlier or later entry, not one step | Chromium skips entries created without a click (leg 7 live smoke); FD ruling | Yes: and pin it in a behavior step (see Recommendations) |
| File glyph in the star slot (HAT fix 1) | Blank gap on local-PDF tabs (every local PDF is a burner) | No |
| Squawk 0246 (app icon) fixed on the flight branch | Operator ruling: the HAT rebuild should carry it | No; done by operator ruling, not as a default |
| Linux packaged walk and Windows uninstall skipped | Operator decision at the HAT | No; recorded as unverified |

## Key Learnings

- **Fail-closed is still a behaviour the operator sees.** When a security design chooses to fail closed (revoke, refuse, 404) on a path reachable through ordinary use, the operator meets that result as UX. It belongs in the plan in the operator's words, with the alternatives, before it is built.
- **A capability token's lifecycle has four verbs, not two:** mint, suspend, re-arm and delete. The re-arm trigger is the delicate part: it must come from the operator's own verb, decided before the navigation starts, never from a navigation event a page can cause.
- **On a frameless window, "the tab strip" is not one drop target.** Over the tabs, a drop lands; on the empty strip, it is a window-drag region. HAT steps and DD wording should name the actual element.
- **Test cost** rose more than in Flight 1. 8,015 tests (+209 since Flight 1's 7,806, +633 since 7,382 at the end of Mission 24) ran in 11.3 s wall clock, against 9.3 s at Flight 1 and the earlier 8.9–10.5 s band (one run, host load not controlled).
  - The suite still has 1 skip and 4 todo, the same as Flight 1. The skip is `release state jq expression …`, which skips when `jq` is not installed on the host; it is environmental, not new.
  - The new `local-pdf-wiring-invariant.test.js` is the one flight file in the ten slowest (about 1.7 s alone). It is a source scan that re-reads source files. `navigation-controller.test.js` grew and is about 1.5 s.
  - The source-scan invariant files are the cost driver. Each re-reads `src/main/**`. A shared cached scan helper would cut this.

## Methodology Observations

All observations are against mission-control **1.2.6**.

1. **`flight` Phase 4/5b (design decisions and Architect review): operator-visible results of fail-closed choices.**
   - *What happened:* DD3/DD4 chose "revoke on leave". Leg 1 then measured its visible result (Back → empty page) and logged it "as designed". Neither the crew interview nor either Architect cycle asked whether the operator accepted that result. The operator confirmed at this debrief that they first saw it at the HAT.
   - *Expected:* the flight skill's crew interview, or the Architect prompt, to ask: "which fail-closed or refusal outcomes can the operator reach through ordinary actions, and has the operator accepted each in plain words?"
   - *Cost:* one unplanned high-risk leg in the middle of the HAT (a design review, a Developer, a live smoke with a follow-up FD ruling, a Reviewer), plus one rebuilt Windows installer and a HAT pause.
2. **`agentic-workflow` HAT protocol (interactive legs): no disposition for steps the operator skips.**
   - *What happened:* the operator skipped part of HAT step 9, all of step 11 and the whole Linux walk. The leg's ACs and the skill offer three outcomes: pass, fixed and re-verified, or accepted as a known issue. None fits "skipped by the operator, so unverified". The FD closed the leg `completed` with one AC left unchecked and annotated. The mission criterion's Linux clause needed an operator ruling at this debrief to be amended.
   - *Expected:* a named "skipped (operator), unverified" disposition, with a rule for how it flows to the flight's checkpoints and the mission criteria.
   - *Cost:* FD judgement at landing, and one debrief question to settle the mission criterion.
3. **`flight-debrief` Phase 2 (crew claims are unverified): recurred.**
   - *What happened:* the Developer reported the one skipped test as new to this flight, compared with 0 in Mission 25's debriefs. It is an environmental `jq not installed` skip, and Flight 1 had the same count. The FD caught it by reading the test output. This is the second flight in this mission with this observation (Flight 1, observation 4).
   - *Expected:* as Flight 1 recorded, the skill tells the FD to verify crew claims about the diff or the metrics before they enter the debrief.
   - *Cost:* one FD check; otherwise a false "new skip" finding and a misdirected action item.
4. **`agentic-workflow` Phase 2 (out-of-scope defects found mid-flight) vs. the operator's "fix it now".**
   - *What happened:* squawk 0246 (the app icon) was found during the HAT. The squawk skill's complete verb assumes its own `squawk/{id}-…` branch and a ready PR. The operator ruled it be fixed now so the HAT rebuild would carry it. It was committed on the flight branch with a `squawk/0246:` subject and went into the flight PR.
   - *Expected:* the skill to name this case: a squawk the operator wants in the current flight's build. Say whether it rides the flight branch and how its sign-off is recorded.
   - *Cost:* none (an independent Reviewer still signed it off). Recorded so a sweep can see whether it recurs.
5. **`agentic-workflow` fix-vs-feature gate: positive record.**
   - *What happened:* the gate split one operator request into a FIX (the glyph) and a FEATURE (the glyph as a file handle). It routed the Back finding to a new reviewed leg.
   - *Expected:* as written.
   - *Cost:* none; it prevented a security-sensitive change from riding the inline-fix path.

## Recommendations

1. **Ask the operator about every fail-closed result reachable through ordinary use, at planning.** In this project's flight designs, add a line per such choice: "What the operator sees: …; accepted by: …". *(Important; it would have prevented leg 7 landing mid-HAT.)*
2. **Pin Chromium's history skip in the `local-pdf` behavior spec.** Add a step to 8b that builds an entry the user never clicked (a `pushState` without a click) between the PDF and the current page, then checks that the chrome's Back still shows the PDF. Name that premise in CLAUDE.md's Electron-bump re-run sentence. *(Important; it is the one leg 7 premise with no automated check.)*
3. **Measure the `beforeunload`-cancelled Back.** Measure whether `did-stop-loading` (or any sweep event) fires after a cancelled chrome Back, and if not, suspend on that path. *(Important; it closes the one unmeasured leg 7 residual on a security surface.)*
4. **Move the Local PDFs design out of CLAUDE.md** into `docs/local-pdf.md`, leaving a short CLAUDE.md pointer with the invariants that must not be broken. *(Minor; maintainability and per-session context cost.)*
5. **Plan the deferred file-handle feature as its own sortie.** It is the local-PDF glyph as a drag-out or save handle: a new IPC and a new way to reach the file, so it needs its own security design. *(Minor; operator-deferred.)*

## Action Items

- [ ] Add the history-skip step to `tests/behavior/local-pdf.md` and name the premise in CLAUDE.md's Electron-bump list (Recommendation 2): **squawk 0247**
- [ ] Move CLAUDE.md's "Local PDFs" paragraph to `docs/local-pdf.md` with a pointer (Recommendation 4): **squawk 0248**
- [ ] Measure the `beforeunload`-cancelled Back residual (Recommendation 3): next flight or sortie in this area
- [ ] Check annotated Save on Windows (mission Known Issue; carried to the mission debrief)
- [ ] Sortie candidate: the local-PDF glyph as a file handle (Recommendation 5)
- [ ] Mission debrief: carry the unverified items (Windows uninstall default, the skipped drags, Linux packaged walk now amended by ruling)
