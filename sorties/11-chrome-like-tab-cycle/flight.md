# Sortie: Chrome-like Tab between the toolbar and the page

**Status**: in-flight

## Charter

### Outcome
With the keyboard alone, Tab and Shift+Tab move between the browser's controls and the page in both directions, as in Chrome, and never stop on Minimize, Maximize or Close.

### Why Now
The operator found that Tab will not cross between the chrome and the page (2026-12-10).
- **Page → chrome is broken** (since Mission 17 Flight 1): the guest tab-boundary handoff focuses `#address` inside the chrome's document but never gives the chrome view the keyboard — `register-browser-ipc.js` `guest-tab-boundary` sends `tab-boundary` with no `focus()` first, where the F6 / Ctrl+L path (`guest-wiring.js` `handleCrossView`) calls `chrome?.focus()` before its send. The `chrome-guest-keyboard-nav` behavior spec could not see it (`pressKey` targets a view directly; `document.activeElement` changes without the view holding the keyboard), and its own apparatus note recorded the symptom (no chrome RootWebArea focus flag on boundary handoffs).
- **Chrome → page was never built**: only F6 enters the page.

The operator verified in Google Chrome that Tab carries from the toolbar into the page and does not land on the window controls.

### Success Criteria
- [ ] Tab past the page's last focusable element puts the keyboard in the address bar (typing lands there); Shift+Tab before the page's first puts it on the chrome's last control before the page — confirmed by a person with a real keyboard.
- [ ] Tab past the chrome's last control before the page puts the keyboard on the page's first focusable element; Shift+Tab before the chrome's first control puts it on the page's last focusable element — confirmed by a person with a real keyboard.
- [ ] Tab never lands on Minimize, Maximize or Close; all three still work with the mouse.
- [ ] No case leaves focus stranded — a load-failure or crash panel, a welcome tab, an internal `goldfinch://` page, a page with nothing focusable — and `tests/behavior/chrome-guest-keyboard-nav.md` is re-authored to the new contract and passes, including a row a person checks for real keyboard focus.

### Constraints
- F6, Shift+F6, Ctrl+L and Enter-in-the-address-bar-focuses-the-page behave exactly as today.
- The guest→main boundary message keeps its trust boundary (main-side `tab-guest` class, payload-minimal, sender-derived wcId); any new chrome→main channel goes through the IPC gate table.
- Only the window controls leave the Tab order; the tab strip stays in it.
- `renderer.js` is at its line budget (zero headroom): the work lands in controllers.

### Operator rulings (charter interview, 2026-12-10)
- Shift+Tab from the chrome's first control goes to the page's last element (mirror of forward).
- With a side panel open the cycle is toolbar → bookmarks bar → page → open media/privacy panel → back to the start (on-screen order; Chrome's side panel follows the page).

---

## Pre-Flight

### Objective
Make Tab a full cycle between the chrome and the page: fix the page → chrome handoff so the chrome view actually takes the keyboard, add the chrome → page handoff (landing on the page's first or last focusable element), take the window controls out of the Tab order, and give automation a read of which view holds the keyboard, so the re-authored `chrome-guest-keyboard-nav` spec can catch this class of defect instead of passing over it.

### Open Questions
- [x] Where does forward Tab wrap? → DD3 (`#address`, operator 2026-12-10).
- [x] Shift+Tab from the chrome's first control? → DD3 (cycle end: open panel's last control, else the page's last element; charter ruling).
- [x] Side panel position in the cycle? → DD3 (after the page; charter ruling).
- [x] Can automation observe keyboard focus? → DD7 (new census field; premise measured at Leg 1 start).
- [x] HAT leg? → yes, operator 2026-12-10 (criteria 1–2 need a real keyboard).
- [x] Does `webContents.isFocused()` report a view's keyboard focus while the app window is NOT the OS-focused window (WSLg, operator in a terminal)? → measured first thing in Leg 1 (DD7 premise); divert rule below.

### Design Decisions

**DD1 — The guest boundary handoff focuses the chrome view before it sends.**
`register-browser-ipc.js` `guest-tab-boundary`: resolve `chromeForTab(wcId)`, call its `focus()`, then `send('tab-boundary', { direction })` — the CLAUDE.md focus-then-send rule, the same order as `guest-wiring.js` `handleCrossView` (`chrome?.focus()` then `chrome?.send('chrome-shortcut-action', …)`). Class, switches (`internalTabs: true, activeOnly: true`) and payload validation are unchanged.
- Rationale: the defect is exactly the missing `focus()`; the chrome-side handler already does the right DOM thing.
- Trade-off: none — but see DD2 for the one window state where moving the keyboard to the chrome is wrong.

**DD2 — During HTML fullscreen the boundary wraps inside the page.**
While the sender's window record holds `htmlFullscreen` for this wcId, the guest covers the whole window and the chrome is not visible. The handler does NOT focus or message the chrome; it answers the guest itself with `tab-focus-edge` (DD4): forward → `first`, backward → `last`. The guest preload has already `preventDefault`-ed the key, so without this the press would do nothing.
- Rationale: DD1 would otherwise move the keyboard into an invisible chrome — a regression the fix itself creates (today's missing `focus()` hides it).
- Trade-off: the fullscreen state is read main-side at event time through the existing accessor `htmlFullscreen.isFullscreen(wcId)` (`src/main/html-fullscreen.js` `isFullscreen`, the guest-wiring Esc branch's membership query) — threaded into `registerBrowserIpc` as a dep, never re-derived from the record; no new state. Applies to internal tabs too (the handler's `internalTabs: true` path). Out of scope, pre-existing: F6 during fullscreen focuses the hidden chrome.

**DD3 — One pure cycle planner; the page is a slot in the chrome's own Tab order.**
New `src/shared/tab-cycle.js` (real ESM, imported by `shortcut-controller.js` beside `tabSequence`; no internal-page route needed). Input: the chrome's live `tabSequence(document)`, the `#webviews` element, `document.activeElement`, the direction, and `pageSlot` (true iff the active tab has a live guest the chrome may hand to: `wcId != null`, neither `loadFailure` nor `crash` — the test the `focus-content` branch uses, `shortcut-controller.js` — **and not `hung`** (`tab.hung`, kept by `hang-notice-controller.js` `onTabHung`): a hung guest would swallow every key, so Tab skips it and the hang notice's Wait / Kill and reload stay the way in. Architect review issue 2; Flight Director ruling). The sequence is split by DOM position against `#webviews` into **pre** (tab strip, toolbar, bookmarks bar, hang notice), **in** (load-failure / crash / welcome panel controls — present only when there is no page slot) and **post** (open media/privacy panel controls; toasts carry no focusables today). The cycle is `pre + [PAGE] + post` when `pageSlot`, else `pre + in + post`.
- Chrome keydown (unmodified Tab / Shift+Tab, lightbox hidden — the lightbox keeps its own trap in `media-controller.js`) returns one of: `{ page: 'first' | 'last' }`, `{ focus: element }`, or `null` (leave Chromium's default move):
  - Forward from the last of **pre** with a page slot → `{ page: 'first' }`.
  - Forward from the last element of the cycle (last of **post**, or last of **in/pre** when there is no page slot and no post) → `{ focus: #address }` (+ select, as today's boundary handler does).
  - Backward from the first element of the cycle (`seq[0]`, the active tab's roving stop) → last of **post** if any, else `{ page: 'last' }` with a page slot, else the cycle's last element.
  - Backward from the first of **post** with a page slot → `{ page: 'last' }`.
  - **A focused tab-strip tab that is not the roving stop** (arrow keys focus a non-active tab, `tabindex=-1`, absent from `tabSequence` — `window-controller.js` "focused tab ≠ active tab") is treated as `seq[0]`'s position for both edge checks (Architect issue 3; Flight Director ruling).
  - Anything else, or an active element not in the sequence → `null`.
  - The keydown listener does nothing when `e.defaultPrevented` or `e.isComposing`. On `e.repeat` it `preventDefault`s only where the planner returns non-null and does not act (a held Tab must not fire a burst of edge focuses that snap back late).
  - **Refusal fallback** (Architect issue 1): `{ page }` results carry a `fallback` target — the move the cycle would make with no page slot (forward: first of **in**, else first of **post**, else `#address`; backward from the first of **post**: last of **pre**; backward from `seq[0]`: the no-page cycle's last element). The chrome awaits `focusActiveGuest(edge)`; on `false` (stale `loadFailure`/`crash`/`hung` push, destroyed view) it focuses `fallback`, so a swallowed Tab never leaves the keyboard where it was. A page whose preload has not run yet keeps document focus (accepted; the next Tab is native).
  - The pre/in/post split (by `compareDocumentPosition` against `#webviews`), the `#tabs` normalisation and the fallback all live in the pure module, tested with a fake document (the `tab-boundary.test.js` pattern; the fake must implement `compareDocumentPosition`).
- **Amendment (Leg 2 design review, Flight Director ruling M1, 2026-12-10):** "not `hung`" is implemented as *not showing the hang notice* — `pageSlot` is false while `tab.hung && !tab.hangDismissed`; after the operator presses **Wait** (`hangDismissed`) the page is a Tab slot again, and Kill and reload remains reachable on the notice.
- The guest's boundary pushes (`onTabBoundary`) use the same planner's targets: forward → first of **post** if any, else `#address` (+ select); backward → last of **pre**.
- Rationale: one decision, unit-testable without DOM or Electron (the `tabBoundary` precedent); the welcome / load-failure / crash panels already sit in the page slot in DOM order, so "no page slot" needs no special-casing beyond `pageSlot`.
- Trade-off: forward wrap lands on `#address`, not on the tab strip (operator ruling — Chrome's cycle starts at the omnibox); the tab strip and back/forward/reload are reached with Shift+Tab from the address bar. A sheet open over the guest holds the keyboard itself and is unaffected.

**DD4 — Entering the page at an edge: `tab-focus-guest` takes an optional edge, the guest focuses its own first/last element.**
- `tab-focus-guest` (gate.chrome, unchanged class) accepts an optional first argument; when it is exactly the string `'first'` or `'last'` (`typeof` checked BEFORE comparing — CLAUDE.md planning rule) and `focusActiveGuest(rec)` succeeds, main sends `tab-focus-edge` `{ edge }` to that guest. Any other value — absent, non-string, unknown — is today's plain focus (F6's call is byte-identical).
- Both guest preloads (`webview-preload.js`, `internal-preload.js` inside its `INTERNAL_ORIGINS` branch) listen for `tab-focus-edge` and focus `tabSequence(document)`'s first or last element with a `HTMLElement.prototype.focus` captured at preload top (the existing captured-natives discipline). Zero tabbables → nothing (the document keeps focus; the next Tab is an immediate boundary handoff). Bundles regenerate via `build:preload` (gitignored).
- `chrome-preload.js` `focusActiveGuest(edge?)` forwards the argument; `renderer-globals.d.ts` updated.
- Both preloads type-check the payload (`edge` exactly `'first'` or `'last'`, else ignore) as defence in depth.
- **Guest-side repeat**: at a boundary, a repeat keydown (`event.repeat`) is now `preventDefault`-ed without a send (today it returns early, so a held Tab runs native Tab past the boundary and can wrap inside the page before the chrome takes the keyboard). Same change in both preloads; the structural-identity pin updated.
- **Ordering premise (measured in Leg 2)**: `webContents.focus()` and the `tab-focus-edge` send travel different pipes. Leg 2 probes it live — a page whose remembered element is mid-page, Tab-entry from the chrome, assert the edge element holds focus and typed text lands there — and records the result in the flight log. If the edge focus can be overtaken by the restore, the preload re-applies it on the next `focus` event of its window.
- Inherited limitation (pre-existing in `tabBoundary`): `tabSequence` is DOM order, not Chromium's positive-`tabindex` order, and an iframe is one stop (spec row 12, #147); edge landing inherits both.
- Rationale: `webContents.focus()` restores the page's last-focused element (F6's DD1 contract, behavior row 7) and Electron exposes no tab-traversal focus; only the page's own document knows its order, and both preloads already carry `tabSequence`.
- Trade-off / accepted: main→guest messages are not `ipcMain` registrations, so no `CHANNEL_CLASS` row; main already sends guests unsolicited messages (`vault-lock-changed`, `rescan-media`), so this adds no new exposure category. A hostile page can ignore or redirect the landing — it can move its own focus at any time anyway. A page still loading (preload not yet run) keeps document focus.

**DD5 — Shift+F6 is untouched.** `'focus-chrome-end'` keeps `chromeLastVisibleTabbable()` (the whole document's last tabbable, a panel control when a panel is open). Only Tab's backward boundary moves to "last of **pre**". With panels collapsed (the spec's precondition) the two agree.

**DD6 — Window controls leave the Tab order.** `#win-min`, `#win-max`, `#win-close` get `tabindex="-1"` in `src/renderer/index.html`; labels, titles and click handlers unchanged; `tabSequence` already excludes `tabindex="-1"`. A unit pin asserts all three carry it.
- Accepted trade-off (operator ruling; Architect issue 6): in a frameless window this removes the keyboard route to the three buttons; the OS's own shortcuts (Alt+F4, Super+arrows) remain, as in Chrome. Leg 2 checks `scripts/a11y-audit.mjs`'s `ACCEPTED` list and `npm run a11y` for a new finding.

**DD7 — Automation census reports which view holds the keyboard.**
`window-census.js` rows gain an always-present `keyboardFocus`: `'chrome' | 'tab' | 'sheet' | 'find' | 'save-prompt' | null`, from each of the record's views' `webContents.isFocused()` (chrome, any `tabViews` guest, sheet, find, save prompt; first true wins in that order; destroyed views skipped; never throws). No wcId is added (the save prompt's census rule). `enumerateWindows` is already admin-only. `mcp-tools.js` description, `docs/mcp-automation.md` and the CLAUDE.md save-prompt census sentence updated.
- **Premise (measured before building on it, Leg 1 step 1)**: with the app window NOT the OS-focused window (operator in a terminal, WSLg), (a) `webContents.isFocused()` on the chrome and on a guest changes after `chrome.focus()` / `guest.focus()`, and (b) exactly one of them reads true. Measured via an admin `evaluate` on the chrome is impossible (main-only API) — the Developer measures with a throwaway main-side probe or the new field itself on the live build, and records the table in the flight log.
- **Divert rule**: if `isFocused()` follows OS window focus (all false while the terminal is in front), the field still ships only if it is reliable while the window IS focused; the spec's keyboard-focus rows become `[by-eye]` and the Flight Director re-plans with the operator.
- Rationale: both the behavior spec and the Mission 17 HAT read the chrome's `document.activeElement`, which moves without the view holding the keyboard; without a keyboard-focus observable this defect class is invisible to every automated run.
- Trade-off: one more census field to keep true.

**DD8 — HAT signal is where typed text lands.** The hands-on check is: cross the boundary with a real Tab, type a few characters, see which control received them. `document.activeElement` (the Mission 17 debrief's "reliable HAT signal") is NOT evidence for a crossing — this flight exists because it lied.

**DD9 — Behavior spec re-authored, not appended.** `tests/behavior/chrome-guest-keyboard-nav.md` keeps its 15 rows' intent, rewrites their focus reads to add `enumerateWindows()` `keyboardFocus` after every crossing, and adds rows (draft — final wording in Leg 2):
1. Window controls: from the active tab's stop, Shift+Tab ×N / Tab ×N in C never yields `win-min` / `win-max` / `win-close` as `activeElement`; `tabSequence` count drop of 3 vs. the pre-flight run recorded.
2. Chrome → page forward: focus the last control before the page in C, `pressKey(C, "Tab")` → census `keyboardFocus: 'tab'`, `evaluate(G)` `activeElement.id === 'f1'` (form fixture), `typeText(G)` lands in `#f1`.
3. Chrome → page backward: focus C's first stop (active tab), `pressKey(C, "ShiftTab")` → census `'tab'`, G `activeElement.id === 'b1'`.
4. Page → chrome forward (the defect row): on `#b1`, `pressKey(G, "Tab")` → census `'chrome'`, C `activeElement.id === 'address'`.
5. Page → chrome backward: on `#f1`, `pressKey(G, "ShiftTab")` → census `'chrome'`, C's last control before the page.
6. Side panel open (media): page last → panel's first control (census `'chrome'`); panel last → `#address`; Shift+Tab from panel's first → G's last (census `'tab'`); Shift+Tab from the active tab's stop → panel's last.
7. No page slot (load-failure fixture, welcome tab, or a hung tab via the existing audit seam): Tab from the last of pre → the panel's control (census stays `'chrome'`); no `tab-focus-edge` attempt.
8. Internal page (jars): Tab from the last of pre → census `'tab'`, `readAxTree(I)` focused node is the page's first control.
9. Fullscreen (fixture with a `requestFullscreen` button, entered by `click`): `pressKey(G, "Tab")` on the last element → census stays `'tab'`, G's `activeElement` is its first element.
10. F6 regression: F6 from C still lands on the page's remembered element (row 7 contract), census `'tab'`.
Each `keyboardFocus` row is `[by-eye]` instead if DD7 diverts.

### Prerequisites
- [x] No open sortie or active mission overlaps (Mission 25 is post-quantum; sorties 01–10 completed).
- [x] Fixtures exist: `tests/behavior/fixtures/keyboard-nav/` (`form.html`, `links.html`, `empty.html`, `iframe.html`); Leg 2 adds a fullscreen fixture there.
- [x] Live apparatus at Leg 1 start: `npm run dev:automation` with `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`, key captured per launch, `connectAutomation()` env-key scripts (operator standing preference — not the registered `goldfinch-dev` MCP server).

### Pre-Flight Checklist
- [x] All open questions resolved (DD7's premise is measured as Leg 1's first step, with a divert rule)
- [x] Design decisions documented
- [x] Prerequisites verified (live apparatus at Leg 1 start)
- [x] Validation approach defined
- [x] Legs defined

---

## In-Flight

### Technical Approach
Leg 1 builds the instrument and proves the defect with it: measure `isFocused()` (DD7 premise), add `keyboardFocus` to the census, then on the unfixed build show a page→chrome boundary Tab leaves `keyboardFocus: 'tab'` while the chrome's `activeElement` reads `address` — the red reading the old spec could not take. Leg 2 builds the behavior (DD1–DD6) on top, with unit tests for the planner, the edge argument, the fullscreen branch, the focus-then-send order and the window-control pin, re-authors the spec (DD9) and runs it. Leg 3 is the hands-on walk.

### Checkpoints
- [x] DD7 premise table recorded in the flight log
- [x] Red reading of the defect via `keyboardFocus` on the unfixed build
- [x] Planner + wiring + fixes landed, unit tests green, gates green on the staged tree
- [x] Re-authored `chrome-guest-keyboard-nav` passes (run 2026-12-10-21-06-53: 25/25 driven checkpoints; row 25(b) is the HAT walk)
- [ ] HAT walk accepted

### Adaptation Criteria

**Divert if**:
- `isFocused()` cannot tell chrome from guest even with the window focused (DD7 divert rule).
- A Tab from the chrome cannot be intercepted before Chromium's default move (e.g. Electron consumes Tab at the end of the chrome document before `keydown` reaches the page) — re-plan the forward-entry mechanism.
- Landing at an edge needs anything beyond the preloads' existing `tabSequence` (e.g. a subframe preload) — that is Mission 17's deferred #147 decision, not this sortie.

**Acceptable variations**:
- The planner's exact return shape and module layout.
- Census `keyboardFocus` spelling of the values, if documented consistently.
- Spec row order and count.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses.

- [x] `keyboard-focus-census` — measure the DD7 premise, add `keyboardFocus` to the window census (+ `WindowCensusRow` typedef, tool description, docs), unit tests (the row `deepEqual`s in `window-census.test.js` gain the key), and record the red reading of the page→chrome defect on the live build.
- [x] `tab-cycle` — DD1–DD6: boundary focus-then-send and fullscreen wrap, `tab-cycle.js` planner and its chrome wiring (refusal fallback, hung, tab-strip normalisation, repeat), `tab-focus-guest` edge + `tab-focus-edge` in both preloads, window controls out of the order; unit tests (incl. an array and an object sent as the edge through the real gate → plain focus, no edge send); the ordering probe; CLAUDE.md; re-author and run `chrome-guest-keyboard-nav`. Existing pins this leg changes on purpose, named so none is "fixed" blind: `guest-visibility-invariant.test.js` (`return focusActiveGuest(rec);` in `tab-focus-guest`), `load-failure-surface-contract.test.js` (argument-less `focusActiveGuest()` fallback — stays valid for F6), `register-browser-ipc.test.js` (`chromeForTab` fake gains `focus`; fullscreen dep), `guest-tab-boundary-preload-pin.test.js` / `preload-channel-literals.test.js` (repeat branch, new listener), `seam-contract.test.js` (`renderer.js` must stay byte-identical — no budget headroom).
- [ ] `hat-and-alignment` — guided hands-on walk with a real keyboard (DD8): both directions, side panel open, welcome/load-failure tab, internal page, fullscreen, window controls, F6/Shift+F6/Ctrl+L regressions.

---

## Post-Flight

### Completion Checklist
- [ ] All legs completed
- [ ] Code merged
- [ ] Tests passing
- [ ] Documentation updated (CLAUDE.md, `docs/mcp-automation.md`, `mcp-tools.js` description)

### Verification
`npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` on the staged tree; `/mission-control:behavior-test chrome-guest-keyboard-nav` passes on the re-authored spec with `keyboardFocus` reads at every crossing; the operator's hands-on walk (Leg 3) confirms charter criteria 1–3 by typed text landing where expected.
