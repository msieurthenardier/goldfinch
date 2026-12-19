# Mission Debrief: PDFs Open in Goldfinch

**Date**: 2026-12-19
**Mission**: [PDFs Open in Goldfinch](mission.md)
**Status**: completed
**Duration**: 2026-12-16 (operator request, planning) - 2026-12-18 (Flight 2 landed, PR #334; shipped in v0.21.0, PR #336)
**Flights Completed**: 2 of 2
**Plugin version**: mission-control 1.2.6

## Outcome Assessment

### Success Criteria Results

| Criterion | Status | Notes |
|-----------|--------|-------|
| A PDF link opens in the tab whether viewable, attachment, generic binary with a `.pdf` name, or a `download` link | met | Flight 1. `web-compat-pdf` 18/18 live. Form posts and in-page `blob:`/`data:` keep saving, by ruling |
| Saving still works from a PDF tab; clicked and app-started downloads unchanged | met | Flight 1. The viewer's Save click is `[by-eye]` (OOPIF) and was walked on the Windows HAT (Flight 2 step 10). Retry and the installer are unit-pinned (rule 2). Annotated Save is a separate Known Issue (below) |
| A no-click download is blocked, every type; a self-navigation to a PDF still shows | met | Flight 1, spec steps 9, 9a, 10, 10a, including a page's own `history.back()` / `location.reload()` onto an attachment |
| ~~The setting restores old behavior~~ | retired | Operator ruling at Flight 1 planning: no setting |
| Opening a `.pdf` from the operating system shows it in a tab, cold or running | met as amended | Windows: packaged installer, cold and running. Linux: the dev-build `local-pdf` run plus the deb's generated association; the packaged walk was skipped (operator ruling at the Flight 2 debrief). macOS: built and pinned only (ruling at Flight 2 planning) |
| Dragging a `.pdf` onto the window opens it; other files do not | met as amended | Over the tabs and the address bar (Windows HAT). Over a page it stays the page's, because Leg 1 found no main-side drop witness (DD5, the operator's pre-made ruling). On Windows the empty tab strip is a window-drag region and takes no drop. Not checked by hand: text file, folder, several files, the welcome panel, over a sheet, a page-started drag. The refusal side is covered only by unit and synthetic tests |
| A local PDF opens in a throwaway session; nothing reaches a persistent jar; not restored | met | `local-pdf` steps 10-11 and the HAT |
| No page or non-PDF file gains reach; the mechanism is a named, assessed decision | met | DD12's named probes are green (`local-pdf` steps 4, 5, 8b, and unit tests); the security assessment is in the Flight 2 flight log. Leg 7's residuals are stated in CLAUDE.md. One is unmeasured: a `beforeunload`-cancelled Back may leave the token live until the next sweep |
| Default-viewer control where the OS allows it, otherwise where the setting is | met | Linux (dev, `xdg-mime`), Windows (packaged, Default apps link), macOS (instructions) |

### Overall Outcome

Yes. The operator's request was "view pdfs in the browser, including clicking links that open instead of downloading, and registering the browser as a pdf viewer". Both halves shipped in v0.21.0, and the release notes say per platform what was checked by hand.

The mission also delivered something the request didn't ask for, at the operator's ruling: a web page can no longer drop files into the downloads folder without a click. The block is silent for now. That is the mission's main open user-facing issue: a page whose download is blocked looks broken with no explanation.

The security posture held to its constraints:
- `isSafeTabUrl` and `guardNav` are unchanged;
- local PDFs travel on a PDF-only app scheme with a 192-bit per-tab token;
- the `GrantFileProtocolExtraPrivileges` fuse stays on, as ruled, because no `file:` tab exists.

The price is complexity. The local-PDF token now has four lifecycle verbs, and that design is the largest single paragraph in CLAUDE.md (below).

The outcome was still the right goal at the end. The scope changes during the mission were narrowings the operator chose with the measured facts in hand: the setting dropped, the drop target narrowed to the toolbar and tabs, and macOS and the Linux deb walk downgraded to "built and pinned".

## Flight Summary

| Flight | Status | Key Outcome |
|--------|--------|-------------|
| 01 PDF links open in the tab | landed | Pure `pdf-open-policy.js` rule table plus the `download-markers.js` fact store, wired in the one `onHeadersReceived` and `will-download`. No-click downloads blocked silently. 2 legs; Leg 2 was 37 files and hit the 2-cycle design-review cap. The spike's STOP (new tabs report no gesture) led to DD14 and DD15 |
| 02 Goldfinch as the system PDF viewer | completed | `goldfinch-file` scheme with a hex token on a fresh burner per file. Intake from argv, second instance, `open-file` and a drop on the chrome. Settings row, Linux/macOS associations, Windows ProgID that never takes the default. 7 legs, including Leg 7 (`local-pdf-history-rearm`), added mid-HAT. Windows HAT walked; the Linux packaged walk and the uninstall check were skipped |

**Flight patterns.** Each flight opened with a measurement spike, and each spike changed designs cheaply:
- Flight 1: the gesture premise was false, and initiator origin splits the table cleanly.
- Flight 2: the scheme lowercases its host, so the token is hex; there is no drop witness; `xdg-mime` falls back to the desktop entry.

The operator named spike-first as the practice to keep. Both flights also had at least one design input the spike did not cover, and both paid for it later:
- Flight 1 found its six operator load sites one at a time, across five separate stages.
- Flight 2's "Back shows an empty page" was measured in Leg 1 and logged "as designed", but never put to the operator. It became Leg 7 in the middle of the HAT.

## What Went Well

- **Spike-first, confirmed by the operator as the practice to keep.** Every Chromium premise the policy rests on was measured on 45.6.0 before anything was built. Each measured premise joined CLAUDE.md's Electron-bump re-run list (`local-pdf`, `web-compat-pdf`).
- **The same architectural move in both flights: a pure decision core, injected facts, single funnels, source-scan pins.**
  - Flight 1: `decideDownload` and its fact store.
  - Flight 2: `chromeAddressFor` (every address pushed to the chrome), `filterLaunchFiles` + `admitLaunchFile` (every intake path), and one re-arm site.

  When Leg 7 changed the token lifecycle, the change stayed local because of these funnels.
- **The flights fit together.** Flight 2's local-PDF tab needed no change to Flight 1's policy. The viewer's plain Save on a `goldfinch-file:` tab reaches rule 7 (`not-http`) and saves (`pdf-open-policy.js:307-308`; measured in Flight 2 Leg 1, DD9).
- **The fix-vs-feature gate routed a security-sensitive request to a reviewed leg.** "Back shows an empty page" got its own leg, design review, live smoke and code review instead of an inline HAT fix. The glyph-as-file-handle request was deferred as a feature.
- **Autonomy was right** (operator). Each flight's flight review ended confirmed (two reviews per flight), and the crews' Architect cycles caught two release-grade defects at planning: the NSIS association that would have overwritten the `.pdf` default, and a typed path normalized to `https:///…`.
- **Honest release notes.** v0.21.0 says per feature what was checked by hand, on which platform, and what was not.

## What Could Be Improved

- **Inventories at planning.** A default-deny rule needs a complete list of its allow-sites. Flight 1's operator load sites surfaced in turn:
  - Leg 1 rows 21/22;
  - DD13;
  - Leg 2 cycle 1;
  - Leg 2 cycle 2;
  - flight review (the certificate-error Proceed).

  The DD8 invariant (`load-site-inventory.test.js`) now pins it, but it came after the fact. Any policy keyed on load provenance should start from a cited inventory.
- **Fail-closed results are UX, and nobody asked the operator about this one.** "Back to a local PDF shows an empty page" was measured in Leg 1 and seen again in Legs 2 and 3, recorded each time as a safety outcome. The operator first met it at the HAT.
  - The cost was one unplanned high-risk leg mid-acceptance, a rebuilt Windows installer and a HAT pause.
  - One planning line would have prevented it: "Back shows an empty page; accept?"
- **Leg sizing.** Flight 1 Leg 2 carried 37 files across three subsystems plus two unreviewed in-flight revisions, and reached the review cap. Flight 2 split its Leg 2 by surface at design review, following Flight 1's lesson, and it went better.
- **HAT coverage was thinner than the plan.** Not checked by hand:
  - the Linux packaged walk;
  - the Windows `.pdf` default after uninstall;
  - most drag cases;
  - annotated Save on Windows.

  The operator chose each skip, and each one is recorded. But there is no named disposition for "skipped, unverified", so each needed a judgement call at landing and one ruling at the Flight 2 debrief.
- **HAT step text named the wrong element.** "Drag onto the tab strip" fails on a frameless window, because the empty strip is a window-drag region.
- **CLAUDE.md grew 15% in this mission** (118,824 → 136,480 bytes, verified). The Local PDFs paragraph is now one 11,451-character line mixing invariants, rationale and leg provenance ("replaces Leg 2's…", "from HAT step 8").
  - The Architect calls this the mission's highest-priority structural concern: the file is loaded into every session, and the longer each clause, the harder a contradiction is to see.
  - Squawk 0248 already moves the Local PDFs block. The PDF/download policy block is the same shape.

## Lessons Learned

**Technical**
- **Ask Chromium who started a download, not the gesture flag.** `getInitiatorOrigin()` is empty for browser-started downloads and non-empty for page-started ones. `hasUserGesture()` is false for most operator actions. The one hole is a page's own `history.back()`, which needs the operator-navigation mark. All of this was measured on 45.6.0 only.
- **Bind provenance to the webContents, never to a URL the page chose.**
- **A capability token has four verbs:** mint, suspend, re-arm and delete. Re-arm must come from the operator's own verb, decided before the navigation starts.
- **The suspend/re-arm machinery is the cost of a session-keyed handler.** `protocol.handle` exposes no requesting webContents. The Architect's view: a per-contents handler would make most of the lifecycle unnecessary, if Electron ever offers one. Re-check this at each bump, and do not reuse the per-partition token handler for other local file types without revisiting this residual.
- **The token's safety rests on partition uniqueness at create.** Two predicates now answer it with the same logic (verified): `isPartitionLive` in `main.js:622`, used by downloads, and `isPartitionInUse` in `register-tab-ipc.js:246`, used by `tab-create`. One shared predicate would remove a drift risk on a security assumption.
- **Main-process files keep growing.** `register-tab-ipc.js` went from 1,579 to 1,731 lines, `guest-wiring.js` from 1,049 to 1,179, `register-download-ipc.js` from 399 to 503, and `main.js` from 2,425 to 2,502 (verified). The local-PDF create branch and `rearmLocalPdfFor` are a natural `local-pdf-tab.js` extraction.

**Process**
- Spike first, then rule on what the spike found. Pre-made rulings (DD5, DD16) turned measurements into decisions without stopping the flight.
- An "every way X can start" inventory belongs in planning for any default-deny policy.
- For each fail-closed or refusal result the operator can reach in ordinary use, write down what they see and get their acceptance in plain words before building it.

**Domain**
- A silent block is a deliberate exception to Mission 14's "nothing fails silently". The toast layer is invisible over a guest, so a notice needs another surface. Candidates are the downloads indicator or an address-bar icon.

## Methodology Feedback

Findings 2-7 restate observations already in the two flight debriefs (`flights/01-…/flight-debrief.md` and `flights/02-…/flight-debrief.md`), so a sweep should count each occurrence once. Neither flight was in service reports 0001-0013, which swept through plugin 1.2.4. All findings are against plugin 1.2.6.

1. **Methodology observation: nothing prompts the mission debrief when the last flight lands.**
   - It is recorded once, in the Mission 25 debrief (Methodology Feedback 1), and covers both missions. Do not count it again here.
   - *This mission's share of the cost:* 1 day undebriefed, with every success criterion still unticked in `mission.md` although both flight debriefs assessed them.
2. **Methodology observation: no question asks for the operator's acceptance of fail-closed results.**
   - *Recurrence.* 1 of 2 flights (F2 observation 1). Flight 1 had an adjacent case: the silent block was put to the operator and ruled on, which is the expected behavior.
   - *Cost.* One unplanned high-risk leg mid-HAT, plus one rebuilt installer.
   - *Where.* `flight` Phase 4/5b.
3. **Methodology observation: crew debrief input is unverified.**
   - *Recurrence.* 2 of 2 flights (F1 observation 4, F2 observation 3).
   - *Cost.* In each flight, the FD's check caught a false statement before it entered the debrief.
   - *Where.* `flight-debrief` Phase 2.
   - *Note.* This debrief applied the same check to both Architects' input. Their file-size figures, the duplicated predicate and rule 7's coverage were confirmed against the code; one claim about popups opened from a burner was not verified and is not repeated here.
4. **Methodology observation: no "skipped (operator), unverified" disposition for HAT steps.**
   - *Recurrence.* 1 of 2 flights (F2 observation 2). Flight 1 deferred its `[by-eye]` items to Flight 2's HAT, and they were walked there.
   - *Cost.* A judgement call at landing, and a mission-criterion ruling at the flight debrief.
5. **Methodology observation: the design-review cap of 2 doesn't react to a class of findings.**
   - *Recurrence.* 1 of 2 flights (F1 observation 1); related to leg sizing (F1 observation 2).
   - *Cost.* One Phase 2d fix round.
   - In Flight 2, splitting the leg at design review is the evidence that the sizing signal helps.
6. **Local lesson: a grouped live behavior test (F1 observation 3).** No cost. The pattern is already recorded in service report 0007 from Mission 25.
7. **Local lesson: a squawk fixed on the flight branch by operator ruling (F2 observation 4).** No cost. Recorded so a sweep can see whether it recurs.
8. **Local lesson (credit): the fix-vs-feature gate (F2 observation 5).**

## Action Items

- [x] Tick the met criteria in `mission.md` and mark the mission `completed`. *(this debrief)*
- [x] Squawk **0251** (open): check annotated Save on Windows, and decide whether to turn off `PdfUseShowSaveFilePicker` (mission Known Issue; operator ruling at this debrief).
- [ ] Squawks already open from this mission: 0244 (`web-compat-pdf` wording), 0245 (vestigial `void h`), 0247 (history-skip step in `local-pdf`, plus the Electron-bump premise), 0248 (move Local PDFs out of CLAUDE.md).
- [ ] When doing 0248, apply the same move to the PDF/download policy bullet, and strip leg/flight provenance from the reference text. Consider one `docs/electron-bump-checklist.md` that CLAUDE.md links to, instead of a growing inline re-run list (Architect).
- [ ] Measure the `beforeunload`-cancelled chrome Back (does a sweep event fire?), and suspend on that path if not. This is the only unmeasured residual on a security surface. *(Next flight or sortie in this area.)*
- [ ] Merge `isPartitionLive` and `isPartitionInUse` into one predicate, and pin that every contents-creation site uses it. *(Maintenance item; it protects the token's partition-uniqueness assumption.)*
- [ ] Add a unit pin: a `goldfinch-file:` chain gives `save` / `not-http` in `pdf-open-policy.test.js`. Today it is measured but not pinned. *(Squawk-sized.)*
- [ ] Extraction candidate: `local-pdf-tab.js` out of `register-tab-ipc.js` (create branch + `rearmLocalPdfFor`). *(Maintenance.)*
- [ ] Sortie candidate: a visible notice and a per-site allow for blocked no-click downloads (mission Known Issue).
- [ ] Sortie candidate: the local-PDF glyph as a file handle (drag out / save). It needs its own security design.
- [ ] Unverified, carried forward:
  - the Windows `.pdf` default after uninstall: pinned only by the NSIS structure and regex tests;
  - the real drag cases listed above;
  - the Linux packaged deb walk: accepted by ruling;
  - everything on macOS: built and pinned, never hand-verified.

  Walk them at the next Windows/Linux HAT that touches this area.
- [ ] Routine maintenance is due at this boundary. See the Mission 25 debrief's last action item.
