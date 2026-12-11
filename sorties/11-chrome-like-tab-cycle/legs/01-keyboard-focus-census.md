# Leg: keyboard-focus-census

**Status**: completed
**Flight**: [Chrome-like Tab between the toolbar and the page](../flight.md)

## Objective
Give automation a read of which view in a window holds the keyboard (`enumerateWindows()` rows gain `keyboardFocus`), prove the read is trustworthy on the live WSLg rig (DD7 premise), and use it to take the red reading of the page → chrome Tab defect on the unfixed build.

## Context
- **DD7** (flight spec): rows gain an always-present `keyboardFocus`: `'chrome' | 'tab' | 'sheet' | 'find' | 'save-prompt' | null`, from each of the record's views' `webContents.isFocused()`, first true wins in that order, destroyed views skipped, never throws, **no wcId added** (the save-prompt census rule).
- **Why**: the `chrome-guest-keyboard-nav` spec and the Mission 17 HAT read the chrome's `document.activeElement`, which moves without the chrome view holding the keyboard. That is how the page → chrome defect (DD1) passed every run. This leg builds the instrument; Leg 2 builds the behavior on top of it.
- **Precedent for the read**: main already trusts `webContents.isFocused()` for view focus — `src/main/register-tab-ipc.js` (`const carryFocus = wasActive && !!getTabContents(wcId)?.isFocused();`, the `chromeNavPending` arm `chromeWc.isFocused()`, and the tab-switch `carriedPageFocus || … ?.isFocused()`). By contrast `win.isFocused()` (the OS window) is documented unreliable under WSLg (`window-factory.js` near "never seeded from win.isFocused()"). The premise to measure is that the per-view read stays meaningful on this rig whether or not the OS window is in front.
- This leg changes **no behavior**: the defect stays in place so the red reading can be taken.

## Inputs
- `src/main/window-census.js` `buildWindowCensus` (zero-state, duck-typed, Electron-free; `viewWcId` / `viewVisible` / `promptPaused` helpers, all null-tolerant and never throwing).
- The three overlay managers all expose `getView()`: `menu-overlay-manager.js` (`getView: () => view`), `find-overlay-manager.js` (`getView: () => view`), `save-prompt-manager.js` (`getView: () => view`). Tab guests: `rec.tabViews` is a `Map<wcId, entry>` with `entry.view` (`register-tab-ipc.js` `rec.tabViews.set(wcId, { view, … })`).
- `test/unit/window-census.test.js` (fakes `mgr(...)` and `rec(...)`; several `assert.deepEqual` row pins).
- Fixtures `tests/behavior/fixtures/keyboard-nav/form.html` (`#f1 #f2 #f3 #b1`).
- Live apparatus: `npm run dev:automation` with `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`, key captured per launch from the `AUTOMATION_DEV_MINT {…}` line, `connectAutomation()` from `scripts/lib/mcp-client.mjs` (read it for the env names it takes). **Never the registered `goldfinch-dev` MCP server** (operator standing preference).

## Outputs
- `src/main/window-census.js`: `keyboardFocus` on every window row (popup entries unchanged), typedef updated.
- `test/unit/window-census.test.js`: new cases + every existing window-row `deepEqual` gains `keyboardFocus: null` (or the right value).
- `src/main/automation/mcp-tools.js` `enumerateWindows` description, `docs/mcp-automation.md` (the *Multi-window semantics* bullet listing the row shape and the `enumerateWindows` table row), CLAUDE.md (the save-prompt line in *Standing unobservable-surfaces list*) — all name `keyboardFocus`.
- Flight log: the DD7 premise table and the red reading.

## Acceptance Criteria
- [x] AC1 — Every window row from `buildWindowCensus` carries `keyboardFocus`, always present, one of `'chrome' | 'tab' | 'sheet' | 'find' | 'save-prompt' | null`. Popup entries do NOT carry it. No new wcId-bearing field appears on any row.
- [x] AC2 — The value comes from `webContents.isFocused()` of, in this order: the chrome view, each `rec.tabViews` entry's `view`, the sheet's `getView()`, the find overlay's `getView()`, the save prompt's `getView()`; the first that reads true wins; `null` when none does.
- [x] AC3 — Never throws and never reports a dead view: a missing manager, a `null` `getView()`, a missing `webContents`, a destroyed `webContents` (`isDestroyed()` true, or `isDestroyed` itself throwing), a missing `isFocused`, or an `isFocused` that throws are each skipped (treated as not focused); `rec.tabViews` absent or not a Map is tolerated.
- [x] AC4 — Zero state: read at call time; a test flips a fake's focus between two calls and the second call sees it (the module's existing zero-state pin pattern).
- [x] AC5 — Unit tests cover: each of the five values; precedence (two views reading true → the earlier in the AC2 order); a focused guest that is NOT the active tab still reports `'tab'`; each AC3 skip case; AC1's key-presence and popup-entry rules. Every existing window-row `deepEqual` in `window-census.test.js` is updated (not deleted).
- [x] AC6 — `mcp-tools.js`'s `enumerateWindows` description, `docs/mcp-automation.md` (both places the row shape is spelled out) and CLAUDE.md's save-prompt census sentence name `keyboardFocus`, state that it is the keyboard-focus read and that a view's `document.activeElement` is not one. The `mcp-tools.js` row-shape list also gains the two fields it is missing today (`chromePid`, `recoveryPaused` — already in the docs table), so the three lists match.
- [x] AC7 — **DD7 premise measured on the live build and recorded in the flight log** as a table (step → `keyboardFocus` read → chrome `activeElement`), with each read taken after a settle poll (see Verification). Passing premise: (a) the value changes to `'chrome'` after a path that calls `chrome.focus()` and to `'tab'` after one that calls the guest's `webContents.focus()`; (b) it is never two views at once (structural) and never stays `null` after such a focus call. The log states whether the Goldfinch window was the OS-focused window during the run, if that can be told, and says so plainly if it cannot.
- [x] AC8 — **Red reading of the defect** on this (unfixed) build, recorded in the flight log: with the keyboard in the form guest on `#b1`, `pressKey(G, "Tab")` → the chrome's `activeElement` reads `address` (the chrome DID act) while `keyboardFocus` stays `'tab'` (the chrome view never got the keyboard).
- [x] AC9 — Live smoke of every existing apparatus primitive against the new state (CLAUDE.md planning rule): `getChromeTarget`, `enumerateTabs`, `enumerateWindows`, `openTab`, `activateTab`, `readDom`, `evaluate` (chrome and guest), `readAxTree`, `pressKey`, `typeText`, `captureScreenshot`, `captureWindow` each return normally; result one line per primitive in the flight log.
- [x] AC10 — Gates green on the staged tree: `git add -A`, then `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`.

## Verification Steps
- AC1–AC5: `node --test test/unit/window-census.test.js`, then the full `npm test`.
- AC6: `grep -n keyboardFocus src/main/automation/mcp-tools.js docs/mcp-automation.md CLAUDE.md` — each file hits; `chromePid` and `recoveryPaused` appear in the `mcp-tools.js` `enumerateWindows` description.
- AC7 — live, one script (scratch dir, not committed), admin key, fixtures served with `python3 -m http.server 8000 --directory tests/behavior/fixtures/keyboard-nav`. Read helper: poll `enumerateWindows()` up to 1 s (50 ms steps) until the row's `keyboardFocus` equals the expected value, recording the first read and the settled read and how long it took. Steps, each followed by a census read and `evaluate(C, "document.activeElement && (document.activeElement.id || document.activeElement.tagName)")`:
  1. Baseline right after the window has booted (no key pressed yet).
  2. `openTab` → `http://127.0.0.1:8000/form.html` (G), `activateTab(G)`, `readDom(G)` has `id="f3"`.
  3. `pressKey(C, "F6")` (focus-content → `focusActiveGuest()` → guest `webContents.focus()`) → expect `'tab'`.
  4. `pressKey(G, "F6")` (guest `before-input-event` → `handleCrossView` → `chrome?.focus()`) → expect `'chrome'`.
  5. `evaluate(C, "window.goldfinch.focusActiveGuest()")` → expect `'tab'`.
  6. `pressKey(G, "Control+L")` — use the key spelling the automation `KEY_MAP` takes for Ctrl+L (read `src/main/automation/input.js`) → expect `'chrome'`.
  7. Repeat 3 and 4 once more (does it flip back and forth reliably?).
- AC8 — continuing in the same run: `pressKey(C, "F6")` → `'tab'`; `evaluate(G, "document.getElementById('b1').focus(), document.activeElement.id")` → `b1`; `pressKey(G, "Tab")`; settle-poll the census for 1 s; record `keyboardFocus` (expected `'tab'` — the defect) and the chrome `activeElement` (expected `address`). If the census reads `'chrome'` instead, STOP and report `[BLOCKED:red-reading-not-reproduced]` with the readings — the flight's diagnosis would be wrong.
- AC9 — in the same session: call each listed primitive once against G / C (`captureScreenshot(G)`, `captureWindow()`), record ok / result shape.
- AC10 — staged-tree gates in that order.
- Teardown: stop only the processes this leg started (the dev launch and the fixture server), by their pid.

## Implementation Guidance

1. **Unit first.** Add a `keyboardFocusOf(rec)` helper in `window-census.js` beside `viewVisible`, in the same style: a local `focused(wc)` that returns `false` for a missing `wc`, a destroyed one (`isDestroyed?.()` in a `try`, a throw counts as destroyed), a missing `isFocused`, or a throwing `isFocused`, else `!!wc.isFocused()`. Then check, in order: `rec.chromeView?.webContents` → `'chrome'`; each `entry?.view?.webContents` over `rec.tabViews` when it is a Map (`instanceof Map` or a `values` function — match how the module's typedef treats it) → `'tab'`; `rec.sheet`, `rec.findOverlay`, `rec.savePrompt` through `typeof mgr?.getView === 'function' ? mgr.getView() : null` (the `viewWcId` idiom) → `'sheet'` / `'find'` / `'save-prompt'`; else `null`. Wrap the whole helper in a `try` returning `null` on any surprise.
2. Put `keyboardFocus` in the row literal (always present), extend the `WindowCensusRow` typedef with `keyboardFocus: 'chrome' | 'tab' | 'sheet' | 'find' | 'save-prompt' | null`, and add a short comment block in the module's voice citing DD7 and why `document.activeElement` is not a focus read. Do not touch popup entries.
3. Tests in `window-census.test.js`: extend the `mgr` fake with an optional `focused` flag on its view's `webContents` (`isFocused: () => focused`), extend `rec` with `chromeFocused` and a way to put guest entries in `tabViews`. Update every existing window-row `deepEqual` (they currently omit the key) — update, never delete.
4. Docs (AC6). Keep `docs/mcp-automation.md` and `mcp-tools.js` saying the same thing: "`keyboardFocus` — which of the window's views holds the keyboard (`webContents.isFocused()`): `'chrome'`, `'tab'` (any of the window's tab guests), `'sheet'`, `'find'`, `'save-prompt'`, or `null`. This, not a view's `document.activeElement`, is the read for whether a key will land in a view: `activeElement` moves inside a document without that view holding the keyboard." In CLAUDE.md's save-prompt bullet, extend the census sentence to mention `keyboardFocus` reports `'save-prompt'` when it holds the keyboard (still no wcId).
5. **Live run (AC7–AC9)** — a scratch script under the session scratch directory using `connectAutomation()`; never commit it; never paste the minted key into any artifact or log. Launch in the background, capture the pid and the mint line, wait for `enumerateWindows()` `booted: true`. The goldfinch MCP server registered in this environment must not be used.
6. Write the flight-log entry (under `## Leg Entries`): what changed, the premise table, the red reading, the smoke list, gate results. Write paths as `<repo>` / `<session-scratch>`, never an absolute path containing a user name.

## Edge Cases
- **Window mid-boot / mid-teardown**: `chromeView.webContents` destroyed during `close` — skipped, may read `null`.
- **Sheet visible but the guest still holds focus** (`noFocus` suggestion sheets keep OS focus on `#address`): the census reports whatever `isFocused()` says — the read is a fact, not an inference from visibility.
- **A hidden (non-active) tab guest reading focused**: report `'tab'` — the field says which kind of view, not which tab; AC5 pins it.
- **Focus events are asynchronous**: a census read immediately after `pressKey` may lag; that is why every live read is a settle poll. Record the settle time; if any read needs more than ~250 ms, say so (Leg 2's spec rows will need the same poll).
- **Divert (DD7)**: if after steps 3–6 the value stays `null` throughout, or never changes between `'chrome'` and `'tab'`, do NOT work around it — finish the unit work, record the table, and signal `[BLOCKED:dd7-premise-failed]` so the Flight Director re-plans with the operator.

## Files Affected
- `src/main/window-census.js` — `keyboardFocusOf`, row field, typedef.
- `test/unit/window-census.test.js` — new cases; existing row pins updated.
- `src/main/automation/mcp-tools.js` — `enumerateWindows` description.
- `docs/mcp-automation.md` — row shape in *Multi-window semantics* and the tools table.
- `CLAUDE.md` — the save-prompt census sentence.
- `sorties/11-chrome-like-tab-cycle/flight-log.md` — leg entry.

## Citation Audit
Checked 2026-12-10 against `main` @ `0fa826a`: `window-census.js` helpers and row literal (whole file read); `getView` in all three managers (`menu-overlay-manager.js:561`, `find-overlay-manager.js:359`, `save-prompt-manager.js` return block); `tabViews.set(wcId, { view, …})` at `register-tab-ipc.js:323`; `isFocused()` call sites at `register-tab-ipc.js:411`, `:1267`, `:1358`; `mcp-tools.js:623` description (lacks `chromePid`/`recoveryPaused` — drift folded into AC6); `docs/mcp-automation.md:492` and `:860`; behavior spec read path (`tests/behavior/chrome-guest-keyboard-nav.md` *Observables Required*). No vanished content.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
