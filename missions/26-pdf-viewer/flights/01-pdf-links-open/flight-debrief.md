# Flight Debrief: PDF Links Open in the Tab

**Date**: 2026-12-17
**Flight**: [PDF Links Open in the Tab](flight.md)
**Status**: landed
**Duration**: 2026-12-16 (planning) – 2026-12-17 (landed; commits `5f3a224`, `cae5754`, PR #333)
**Legs Completed**: 2 of 2
**Plugin version**: mission-control 1.2.6

## Outcome Assessment

### Objectives Achieved

PDFs a server marks as attachments, or sends as generic binary with a `.pdf` name, now render in Chromium's viewer in the tab. A clicked `download`-attribute link to a PDF loads in the same tab and jar. Every download the operator starts with a click, and every download the app starts (media panel, Retry, update installer), saves as before. A download a web page starts without the operator's click is blocked silently, for every file type.

The policy has three parts:
- **Decision module.** One pure module, `src/main/pdf-open-policy.js`, holds an ordered rule table.
- **Fact store.** One in-memory store, `src/main/download-markers.js`, holds the freshness-bounded facts the rules read.
- **Wiring.** The rules are applied in the existing `onHeadersReceived` and `will-download`.

No new IPC channel was added, and `renderer.js` is untouched. Every Chromium premise was measured on Electron 45.6.0 before anything was built.

Verification:
- `web-compat-pdf` (rewritten) passed 18/18 live: `tests/behavior/web-compat-pdf/runs/2026-12-17-14-32-10.md`.
- Unit suite: 7,806 tests, 7,801 pass, 0 fail.
- Typecheck, lint and format check are clean.
- Two flight-review cycles; the second confirmed.

### Mission Criteria Advanced

- **Criterion 1 (PDF links open in the tab): met for this flight's scope.** Steps 1–6 and 9a of the spec cover it. Form posts keep saving (step 7). `blob:`/`data:` are out of scope by ruling.
- **Criterion 2 (saving still works; clicked and app-started downloads unchanged): met**, except the viewer's own Save click. It cannot be driven by automation and is unit-pinned; it is carried to Flight 2's HAT. Retry and the installer are unit-pinned (rule 2).
- **Criterion 3 (no-click downloads blocked, every type; a self-navigation to a PDF still shows): met** (steps 9, 9a, 10, 10a), including a page's own `history.back()` / `location.reload()` onto an attachment.
- **Retired criterion (the setting): retired by operator ruling.**
- **Carried to Flight 2's HAT:**
  - the viewer's Save click;
  - a `download`-link PDF in a burner tab;
  - a clicked download inside a cross-site frame.

## What Went Well

- **The measurement spike caught the false premise before code existed.** Leg 1 recorded 26 cases. Its STOP finding was that downloads in a tab opened by a click report `hasUserGesture() === false`, exactly like a script-opened tab. That went to the operator as a ruling ("witness the click", DD14) instead of shipping a block that would have refused the operator's own clicks.
- **The table also gave the strongest decision of the flight (DD15).** `getInitiatorOrigin()` is non-empty for every download a page starts and empty for every download the browser starts. Rule 5 stays three short branches (5a/5b/5c).
- **Pre-made rulings let measurements turn into decisions without a stop.** DD16 (does a page's `history.back()` arrive browser-initiated?) carried both outcomes before Leg 2 measured it. The answer ("yes") built the operator-navigation mark with no escalation.
- **Pure decider with injected facts** (the planner/actuator shape). The full matrix (54 tests) is cheap, each Leg 1 row is a test, and the wiring is pinned by neuter-verified source scans: `download-policy-wiring-invariant.test.js`, the `open-tab` sender count, and the cert-override mark-before-`loadURL` pin.
- **Fail-closed defaults hold.** An unknown gesture saves. An absent dependency never diverts and never blocks (DD12). A divert re-checks `isSafeTabUrl` inside the deferred load.
- **Per-leg design review earned its cost.**
  - Cycle 1 found the URL-keyed page-open record defeatable by a page opening the same URL twice or a slow server, and found popups unmeasured.
  - Cycle 2 found a third `open-tab` sender, the jars page, which would have blocked the operator's own downloads in tabs opened there.
- **Live behavior test in four groups, judged as it ran.** The Validator could re-observe live state, every trace reason matched the spec, and the operator's real Downloads folder stayed untouched (isolated downloads folder).
- **Test cost stayed flat.** About +424 tests since Mission 25 Flight 2's 7,382 (about 140 from this flight), with wall clock at 9.3 s against the prior 8.9–10.5 s band. The new suites are pure and millisecond-fast.

## What Could Be Improved

### Process

- **Operator-initiated load sites were found piecemeal.** In turn, these surfaced at Leg 1 (rows 21/22), at DD13's design, at Leg 2 cycle 1, at cycle 2, and finally at flight review:
  - address bar and bookmarks;
  - MCP navigation;
  - back, forward and reload;
  - kill-reload;
  - the jars page's open-in-jar;
  - the certificate-error Proceed.

  One enumerated "every way a load or new tab can start" inventory at planning time, each row cited to its call site, would have found them together. Leg 1's measurement table was the right instrument; its row list should have been that inventory.
- **The FD made an uncited claim at flight review.** It said kill-reload was unmarked; it was marked, through the `tab-navigate` verb. The Reviewer corrected it. This is the class of error the project's "cite the call site" planning rule exists for, and the FD's own hand-off text is not exempt.
- **Leg 2 was large.** It changed 37 files across three subsystems: the header rewrite, the download registrar and tab creation. It also carried two in-flight design revisions that no one had reviewed. The review cap (2 cycles) was reached, and cycle 2's medium findings were applied without a third look. A seam existed after the pure modules, the registrar and the `main.js` wiring: rules 5b/5c defaulting to "continue" until the click-witness half landed.

### Technical

- **Debt: the "mark at every operator load site" contract.** `markOperatorNavigation` is called at the six `tab-navigate` verbs, the four automation nav ops, and the cert-override Proceed. Each existing site is pinned, but a NEW `loadURL` / `reload` / `goBack` site in `src/main/**` gets no warning. It fails closed: a non-PDF attachment there would be blocked silently.
- **FIFO correlation, not identity.** A page-opened tab's stamp is matched by URL through a FIFO between `setWindowOpenHandler` and `tab-create`. The two-window swap is an accepted residual.
- **Provenance is split across three places.** The facts about where a tab came from live in the `tabViews` entry, the popup registry entry and the marker store. One "provenance of this contents" record would be easier to reason about. Not urgent.
- **File growth.** `guest-wiring.js` went from 1,049 to 1,083 lines and `main.js` grew. A download-specific slice of `guest-wiring.js` (the activation witness and page-open pushes) is an extraction candidate when that file is next touched.
- **Leftover line.** The `register-download-ipc.test.js` pending-media test has a vestigial `void h` line.
- **Accepted residuals recorded in the flight:**
  - a page can still start a download for up to 5 s after the operator's click (Chromium's activation window; the 6.5 s blob case is blocked);
  - a same-origin subframe `<a download>` diverts the top page;
  - an operator-navigation mark from a navigation that failed lingers for up to 30 s;
  - two windows opening the same URL at once can swap stamps.

### Documentation

- **The README, CLAUDE.md and `docs/dev-testing.md` were updated in-flight.** CLAUDE.md gained the PDF/download policy bullet and the Electron-bump premise list (initiator included). The Developer's debrief input said CLAUDE.md was unchanged; `git diff main...HEAD -- CLAUDE.md` shows otherwise.
- **The `web-compat-pdf` spec needs wording amendments** from its first run. These are evidence and wording only, with no behavior change:
  1. name step 3's observable;
  2. step 4's address source;
  3. how step 7 goes back;
  4. per-sub-action attribution in step 9;
  5. counts, not names, for repeated `file (n).txt`;
  6. step 10b's `ERR_FAILED (-2)` is expected;
  7. `document.hasFocus()` may read false on the address-bar rows;
  8. drop step 14's unreachable console half;
  9. tabs accumulate, so tab 3 must be re-activated before steps 12–13;
  10. step 1 timed in one script call.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|-----------|--------|--------------|
| DD14 added: witness the click that opens a tab/popup | Leg 1 STOP: clicked new-tab downloads report no gesture | Yes: a policy keyed on an Electron accessor gets a measured table and a STOP rule first |
| DD13 (marks at `loadURL` sites) superseded by DD15 (initiator split) | The table split cleanly on initiator; DD13 also missed operator-created tabs | Yes: prefer a Chromium-provided fact to a hand-maintained marker where one is measured |
| Page-open record → per-contents stamp via a chrome-carried `scriptOpened` flag | Design review: URL-keyed, consumable, TTL-bound record defeatable by the page | Yes: bind provenance to the contents, never to a URL a page controls |
| DD16 operator-navigation mark built | Measured: a page's `history.back()` arrives browser-initiated on a committed tab | Yes (pre-made rulings) |
| Cert-override Proceed marks | Found at flight review: an operator load site missing from the inventory | Yes: enumerate load sites at planning (see Recommendations) |
| `guest-wiring` takes no `now` dep (the clock lives in the store) | Simpler; the store already had an injected clock | No (local choice) |
| Behavior test run in four live groups | 18 checkpoints; grouping kept each verdict live and judged before advancing | Yes for long specs with live continuation |

## Key Learnings

- **"Who started this download" is answered by Chromium's initiator origin**, not by `hasUserGesture()`. The gesture is false for every operator action that does not click inside the page (address bar, automation, a new tab's first load, the viewer's Save). The initiator is empty for browser-started loads and non-empty for page-started ones, with one hole: a page's own `history.back()` arrives browser-initiated, which is why the operator-navigation mark exists. All of this is measured on 45.6.0 only, and CLAUDE.md's Electron-bump list now carries it.
- **Bind provenance to the webContents**, never to a URL the page chose. Any URL-keyed, consumable, TTL-bound record can be exhausted or outlasted by a hostile page.
- **A default-deny rule needs a complete inventory of its allow-sites.** Rule 5c blocks an unmarked browser-initiated load, so every operator load site is load-bearing.
- **The toast layer is invisible over a guest.** A notice for anything that happens in a tab needs another surface (operator ruling: silent for now; a notice plus per-site allow is the follow-up).

## Methodology Observations

All observations are against mission-control **1.2.6**.

1. **`agentic-workflow` Phase 2a, step 4 (design-review cap of 2).**
   - *What happened:* Leg 2's second review still found three medium findings. The FD applied them as "mechanical" without a third look, as the skill allows. Separately, the cert-override load site, which was in the same class as cycle 2's finding (a missing operator path), surfaced only at Phase 2d.
   - *Expected:* the cap to prompt a re-split or a scoped re-check when the last cycle's findings are a CLASS rather than isolated items.
   - *Cost:* one Phase 2d fix round (one Developer and one Reviewer spawn).
2. **`agentic-workflow` Phase 2a (leg sizing).**
   - *What happened:* the skill's guidance to size by decisions, not effort, kept Leg 2 whole: one feature slice. In practice it carried two unreviewed in-flight design revisions as well.
   - *Expected:* "a leg that carries in-flight design revisions is split at the revision seam" as a sizing signal.
   - *Cost:* a 37-file leg; review-cycle pressure (see 1).
3. **`behavior-test` Phase 4 (execution modes).**
   - *What happened:* the skill describes per-checkpoint live messaging or re-spawn per checkpoint. The FD grouped 18 checkpoints into four live groups, each judged before the next group ran, as an Orchestrator choice.
   - *Expected:* the skill to name grouping as an option and its rule (judge before advancing, so live re-observation stays possible).
   - *Cost:* none; it saved roughly 14 round trips. Recorded so a sweep can see whether other projects do the same.
4. **`flight-debrief` Phase 2 (crew input is unverified).**
   - *What happened:* the Developer's debrief input stated that the flight diff changed no CLAUDE.md line; it changed five. The Architect suggested adding the initiator premise to the Electron-bump list; it was already there. The FD caught both by checking.
   - *Expected:* the skill to say that the FD verifies crew claims about the artifact or diff before they enter the debrief.
   - *Cost:* two FD checks; without them the debrief would have carried two false statements.
5. **`agentic-workflow` Phase 2d (FD hand-off text).**
   - *What happened:* the FD's "known issue" brief to the Reviewer contained one uncited, wrong claim (kill-reload unmarked).
   - *Expected:* the skill's Reviewer prompt asks the Reviewer to verify FD-supplied known issues rather than accept them. This time it did, and corrected the claim.
   - *Cost:* none (caught). It shows that FD-authored context is a source of error like any other.

## Recommendations

1. **Pin the operator-load-site contract with an inventory invariant** (Important; before or in Flight 2). A source scan enumerates every `loadURL(` / `.reload(` / `goBack(` / `goForward(` / `reloadIgnoringCache(` in `src/main/**` against an allowlist. Each entry is marked either "writes `markOperatorNavigation`" or "exempt, because …". The count is pinned, so a new load site fails the suite until it is classified. Flight 2's launch, drag-and-drop and `open-file` intake will add such sites.
2. **Flight 2 design must state how a local PDF interacts with the download policy.** Specifically:
   - whether a burner contents that loads a local PDF is a web guest (DD12) or is exempt;
   - whether its first load is uncommitted, and so takes rule 5b with no stamp → save;
   - whether the viewer's Save on a non-http address passes rule 5c's `viewerSave` test (`pdf-open-policy.js:297` requires PDF-like and URL equality) or reaches rule 7.

   Measure these in Flight 2's spike, as Leg 1 did.
3. **Make "every way a load or new tab can start" a planning-time inventory** for any policy keyed on load provenance, with each row cited and then measured. That one table would have found this flight's six operator load sites at once.
4. **Apply the `web-compat-pdf` wording amendments** from the run log (squawk 0244).
5. **Follow-up sortie (operator's stated intent): a visible sign of a blocked download** plus a per-site allow. The toast layer cannot be used over a guest. The downloads indicator or an address-bar icon are the candidates named at planning.

## Action Items

- [ ] Squawk 0244 (`squawks/0244-web-compat-pdf-spec-wording.md`): apply the 10 `web-compat-pdf` spec wording amendments.
- [ ] Squawk 0245 (`squawks/0245-register-download-ipc-test-void-h.md`): remove the vestigial `void h` line.
- [ ] Flight 2 planning: operator-load-site inventory invariant (Recommendation 1) and the local-PDF × download-policy measurements (Recommendation 2).
- [ ] Later sortie: a visible notice for a blocked download with a per-site allow (mission Known Issues).
- [ ] Flight 2 HAT: the viewer's Save click, a `download`-link PDF in a burner tab, a clicked cross-site frame download.
