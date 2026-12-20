# Leg: will-prevent-unload

**Status**: completed
**Flight**: [Navigation and Local-PDF Hardening](../flight.md)

## Objective

A web page's `beforeunload` guard no longer silently cancels navigation:
- the operator's Back, Forward, Reload, hard reload and address-bar navigation raise one Leave/Stay confirmation, and proceed on Leave;
- automation's `navigate`, `goBack`, `goForward` and `reload` proceed without a dialog;
- a navigation the page starts itself keeps today's behaviour.

## Context

**Finding #2** (maintenance report 2026-12-19).
- No contents registers `will-prevent-unload` (grep of `src/`: none).
- Measured on Electron 45.6.0: once a page has user activation, its `beforeunload` guard cancels main's `loadURL`, `goBack` and `reload` with no feedback. A listener that calls `event.preventDefault()` lets all three proceed.
- Injected input counts as user activation, so an automation click arms a guard too.

**Electron's contract** (`will-prevent-unload`):
- The event is emitted synchronously from `RunBeforeUnloadDialog`. `preventDefault()` must be called inside the listener to let the unload proceed.
- Electron's own example uses `dialog.showMessageBoxSync`. That blocks the main process: every window, the MCP server and every timer. A sync dialog that loses modality (WSLg, the reveal gate's stranding lesson) would freeze the app with no timeout.

**FD design rulings** (operator delegated design calls: "complete the mission autonomously"; recorded in the flight log):

- **DR1, operator verbs: ask asynchronously, then replay.**
  - Applies to the `tab-navigate` verbs `loadURL`, `reload`, `reloadIgnoringCache`, `goBack` and `goForward`.
  - Each verb notes an "operator verb pending" record for the tab, with a replay closure, before it calls Electron.
  - When `will-prevent-unload` fires for a tab with that record, the listener does NOT call `preventDefault`, so this attempt is cancelled as today. It then raises ONE async native confirmation: `dialog.showMessageBox` with an `AbortSignal`, parented on the tab's window.
  - On **Leave**, it arms a one-shot bypass for that tab and runs the replay. The replay re-enters the same verb path, so the operator-navigation mark, the local-PDF re-arm and credential restore all run again.
  - The next `will-prevent-unload` for that tab within the bypass window (5 s) calls `preventDefault` and consumes the bypass.
  - On **Stay**, a timeout or an abort, nothing more happens.
- **DR2, automation verbs: proceed.**
  - `automation/nav.js` `navigate`/`goBack`/`goForward`/`reload` note an "automation verb pending" record before calling Electron. The listener calls `preventDefault` for it. No dialog is ever raised by automation.
  - Rationale:
    - `closeTab` already discards a guarded page: tabs are torn down with `webContents.destroy()` (`register-tab-ipc.js` tab-close, `entry.view.webContents.destroy()`), which runs no `beforeunload`. Proceeding adds no new capability.
    - A native dialog raised by automation lands on the operator's screen. That is the reveal gate's lesson.
    - A refusal would need the void `goBack`/`reload` ops to start waiting for an outcome.
  - When both records exist, the LATEST noted wins.
- **DR3, no verb pending: today's behaviour, traced.**
  - This covers a navigation the page starts itself (its own `location.href`, a link click inside the page) and any event with no fresh record. There is no `preventDefault`, so the navigation is cancelled as today, and the trace prints one line.
  - Stated residual: a link the operator clicks inside a guarded page does nothing (Chrome would ask). Main cannot replay a renderer-initiated navigation: the event carries no target.
- **DR4, the dialog:**
  - **Text.** Fixed text from main only, never page text. Title `Leave page?`. Message `Leave <host>?`, where `<host>` is the tab's committed URL's hostname cleaned with `display-text.js` `cleanDisplayText`, or `this page` when there is none. Detail `Changes you made may not be saved.`
  - **Buttons.** `['Stay', 'Leave']`, `defaultId: 0`, `cancelId: 0`, `noLink: true`.
  - **One per window.** A request while that window's slot is busy is treated as Stay (traced).
  - **Aborted (treated as Stay, replay never runs)** on:
    - the tab's main-frame `did-navigate`;
    - the tab's `destroyed`;
    - the window's `close`;
    - a NEW operator verb on the same tab;
    - `onTabLeftFront` for that tab (tab switch, move, close);
    - 60 s.
  - **Slot release.** The slot is released on the abort, not on the promise (reveal-gate pattern).
  - **Background tabs.** A tab that is not its window's active tab gets the same dialog. The verb is the operator's own (e.g. the tab context menu), and the host names the page.
- **DR5, clearing pending records.** A tab's pending verb record clears:
  - at the tab's main-frame `did-navigate`, `did-fail-load` and `did-stop-loading`, all of which run after the listener for the same attempt (re-measured in step 1);
  - at `destroyed`;
  - after 10 s (TTL, injected clock).

  A bypass clears when consumed, after 5 s, or at `destroyed`.
- **DR6, belt and braces (flight spec).** When the listener does not proceed, it also runs `suspendLocalPdfsExceptCurrent` for the tab. The existing `did-stop-loading` sweep already closes the residual: finding #71, which also makes CLAUDE.md's "(a `beforeunload` prompt holds that open)" wrong.
- **DR7, scope.**
  - Wired on tab web guests only (`wireTabViewEvents`, not internal tabs).
  - Popups get no listener. No chrome or automation verb targets a popup, so DR3 is already their behaviour; a listener there would be inert.
  - Tab close is unaffected (it is `destroy()`).

**Architecture.** A new Electron-free module `src/main/unload-guard.js` exports `createUnloadGuard({ showConfirm, now, setTimeout, clearTimeout, logger, trace })` and is constructed once in `main.js`:
- `showConfirm` reuses the reveal gate's `(win, options, signal) => dialog.showMessageBox(win, { ...options, signal })` shape (`main.js` `showConfirm:`).
- `trace` is on when `GOLDFINCH_UNLOAD_TRACE=1`. The one line format is `[unload-guard] decision=<proceed-automation|proceed-bypass|asked|busy|none> outcome=<leave|stay|timeout|aborted>`, with no URL, host or title.

Methods (names indicative; the Developer may refine them and records any change in the flight log):
- `noteOperatorVerb(wcId, replay)`;
- `noteAutomationVerb(wcId)`;
- `onWillPreventUnload(event, { wcId, win, url })`;
- `committed(wcId)`, `settled(wcId)`, `forget(wcId)`, `tabInactive(wcId)`, `windowClosed(win)`.

## Inputs

- Branch `flight/01-navigation-and-local-pdf-hardening`, on `main` at `50480a7` (Electron 45.8.2).
- `register-tab-ipc.js` `tab-navigate` handler (`gate.owningChrome.on('tab-navigate', …)`), `rearmLocalPdfFor`, `reloadOrLoadEffective`, `onTabLeftFront`.
- `guest-wiring.js` `wireTabViewEvents` (`suspendLocalPdfsExceptCurrent`, the `did-navigate` / `did-stop-loading` / `did-fail-load` handlers, the per-tab `destroyed` forgets).
- `automation/nav.js` (four ops, `deps.markOperatorNavigation?.(wcId)`).
- Both production `createEngine(getChromeContents` sites: `main.js` around line 901 (deps include `markOperatorNavigation` at ~945) and `app-lifecycle.js` around line 561 (`markOperatorNavigation` at ~592).
- `main.js` `showConfirm:` (~819) and `display-text.js` `cleanDisplayText`.

## Outputs

- **New:**
  - `src/main/unload-guard.js`;
  - `test/unit/unload-guard.test.js`;
  - a wiring invariant test, `test/unit/unload-guard-wiring-invariant.test.js` or an extension of an existing invariant file;
  - behavior spec `tests/behavior/beforeunload-navigation.md` with its fixture, written but NOT run in this leg (the FD runs it at flight end).
- **Modified:**
  - `register-tab-ipc.js`: note the verb and replay through the same path; `onTabLeftFront` gains the guard's `tabInactive`;
  - `guest-wiring.js`: the one listener, plus clears;
  - `automation/nav.js`: `noteAutomationVerb`;
  - `main.js`, `app-lifecycle.js`: construct and thread the guard;
  - `window-factory.js`: window `close` → `windowClosed`, if that is where window close fans out;
  - `docs/mcp-automation.md`: navigation ops proceed past a `beforeunload` guard;
  - `docs/dev-testing.md`: the trace variable;
  - `CLAUDE.md`.

## Acceptance Criteria

- [ ] **AC1, re-measure first (flight Divert criterion).**
  - A standalone probe on the installed Electron 45.8.2 (`WebContentsView` guest, guard armed after one `sendInputEvent` click) records, with no listener and with a `preventDefault` listener, the outcome of main's `loadURL`, `navigationHistory.goBack` and `reload`.
  - It records the event order of `will-prevent-unload` against `did-stop-loading` / `did-fail-load` / `did-navigate`.
  - It records that a replay after a cancelled attempt, with a one-shot `preventDefault`, proceeds.
  - Results go in the flight log. If 45.8.2 shows a prompt by default or `preventDefault` no longer proceeds, STOP and signal `[BLOCKED:divert-will-prevent-unload]` (flight Adaptation Criteria).
  - The probe lives in `<session-scratch>`, not the repo.
- [ ] **AC2, guard module (unit, fake clock/dialog/webContents).** `unload-guard.test.js` covers:
  - (a) operator verb + guard → no `preventDefault`, one `showConfirm` with the fixed text and `cancelId`/`defaultId` 0, parented on the window;
  - (b) Leave → replay called once, and the next event within 5 s is `preventDefault`ed and consumes the bypass; a second event is not;
  - (c) Stay → no replay;
  - (d) automation verb → `preventDefault`, no dialog;
  - (e) latest-noted-wins between operator and automation;
  - (f) no record → no `preventDefault`, no dialog;
  - (g) busy window → second request is Stay, no second dialog;
  - (h) each abort → the signal fires and the replay is never called even if the promise later resolves Leave: commit, destroyed, window close, new operator verb on the tab, `tabInactive`, 60 s;
  - (i) TTL expiry of the pending record (10 s) and of the bypass (5 s);
  - (j) the host is cleaned, and `this page` is shown for no host;
  - (k) every method rejects a non-integer `wcId` without throwing and a malformed `win`/event without throwing;
  - (l) `showConfirm` rejecting or throwing → Stay, slot released.
- [ ] **AC3, operator wiring.**
  - Every `tab-navigate` branch for `loadURL`, `reload`, `reloadIgnoringCache`, `goBack` and `goForward` calls `noteOperatorVerb` before its Electron call. The replay re-enters the same code path: same safety checks, `markOperatorNavigation`, `rearmLocalPdfFor`, `restoreRecordedCredentials`.
  - `stop` and `kill-reload` do not note.
  - A unit test drives the REAL `tab-navigate` handler through `test/helpers/ipc-gate-fixture.js`. Its fake `wc` emits `will-prevent-unload` from `goBack`/`loadURL`, its fake `showConfirm` answers Leave, and the test asserts the verb ran twice, the second time with `preventDefault` called, and that the second run marked the operator navigation again. This drives the scenario from its own trigger, the chrome's verb, not by calling the guard directly.
- [ ] **AC4, automation wiring.**
  - `automation/nav.js` `navigate`, `goBack`, `goForward` and `reload` call `deps.noteAutomationVerb?.(wcId)` after `resolveContents` and the internal check, before the Electron call.
  - Both production `createEngine` sites thread `noteAutomationVerb`. This is grep-pinned like `markOperatorNavigation`, and the pin is neuter-verified: remove one site's line and the test goes red.
  - A unit test in the existing nav test file asserts the call order.
- [ ] **AC5, listener wiring.**
  - Exactly one `will-prevent-unload` listener exists in `src/main/**`. It is in `guest-wiring.js` `wireTabViewEvents`, skipped for internal contents (source-scan pinned).
  - `did-navigate` (main frame) → `committed`; `did-fail-load` (main frame) and `did-stop-loading` → `settled`; `destroyed` → `forget`.
  - The listener runs `suspendLocalPdfsExceptCurrent(resolveEntry())` whenever it does not proceed.
  - The listener body is wrapped so a throw never escapes, which would abort the event.
- [ ] **AC6, shared-mechanism regression (planning rule).** Existing tests stay green unchanged, and each item is named in the flight log as checked:
  - **Operator-navigation mark and PDF/download policy (DD16):** `download-policy-wiring-invariant.test.js`, `pdf-open-policy.test.js`; the replay re-marks.
  - **Local-PDF re-arm and sweep order:** `local-pdf-wiring-invariant.test.js`, the `rearm(` source scan (the file set is unchanged: `rearm(` still appears only in the store and `register-tab-ipc.js`, and the replay reuses `rearmLocalPdfFor`), and `guest-wiring.test.js` sweep-order pins.
  - **Load-failure Retry with credential restore:** `display-url.test.js` and the Retry tests.
  - **Hang notice and kill-and-reload:** `kill-reload` is untouched.
  - **The reveal gate's `tabInactive` / commit aborts:** `onTabLeftFront` still calls the reveal gate's `tabInactive` first, and the reveal-gate tests are green.
  - `npm test`, `typecheck`, `lint` and `format:check` are green.
- [ ] **AC7, docs.**
  - CLAUDE.md: "(a `beforeunload` prompt holds that open)" in *Local PDFs* is corrected. Measured: no prompt appears, and the `did-stop-loading` sweep closes the window (finding #71).
  - CLAUDE.md: a short *Navigation and `beforeunload`* paragraph states DR1–DR3, the residual, the one-listener pin and the trace variable.
  - CLAUDE.md *App database* Electron-bump list: "re-measures `will-prevent-unload` semantics (no listener cancels silently; `preventDefault` proceeds; listener before `did-stop-loading`)".
  - `docs/mcp-automation.md` states that navigation ops proceed past a guard.
  - `docs/dev-testing.md` lists `GOLDFINCH_UNLOAD_TRACE=1`.
  - Keep the CLAUDE.md additions short: Flight 2 slims this file.
- [ ] **AC8, behavior spec authored (not run here).** `tests/behavior/beforeunload-navigation.md` (format per `.flightops/ARTIFACTS.md` *Behavior Test — Spec*) has a local fixture page that arms `beforeunload` (`event.preventDefault(); event.returnValue = ''`) and steps for:
  - (1) MCP click to give activation, then MCP `goBack` → the tab leaves (DR2);
  - (2) re-arm, then MCP `reload` and `navigate` → proceed;
  - (3) re-arm, then the chrome's Back via admin chrome `evaluate`, or `pressKey` Alt+Left on the chrome → the tab is still on the page after 65 s (the dialog timed out as Stay), with the trace lines `decision=asked` and `outcome=timeout`. The dialog's appearance and the Leave button are `[by-eye]`/HAT;
  - (4) a page-initiated `location.href` with a guard → stays, trace `decision=none`.

  The spec states that a live run raises a real native dialog on the operator's screen for up to 60 s: do not click it, and use a >60 s timeout.

## Design Review Amendments (binding; they supersede any conflicting text above)

These come from the design review of 2026-12-19, "approve with changes". Every item was adopted.

- **A1, `load-site-inventory.test.js` (DD8).** Lifting the verb body into `runNavigateVerb` re-keys five sites:
  - from `register-tab-ipc.js :: tab-navigate :: loadURL/reload/reloadIgnoringCache/goBack/goForward`;
  - to `:: runNavigateVerb :: …`.

  Re-key them and keep their `marks` justification. `EXPECTED_PER_FILE['register-tab-ipc.js']` stays 8 unless the change adds or removes a call-shaped token; if it does, classify the new site. Add the test to Files Affected.
- **A2, aborts come from a `watch` dependency, not `window-factory.js`.**
  - Copy the reveal gate's `watch(sender, win, onGone) => disposer` pattern (`main.js` ~822-835: `sender.once('did-navigate'|'destroyed')`, `win.once('close')`).
  - `createUnloadGuard` takes `watch`, and `main.js` wires it the same way. Drop `windowClosed(win)` and `committed(wcId)` as abort sources, and make no `window-factory.js` change.
  - `guest-wiring.js` keeps only what clears the PENDING record: `settled(wcId)` at main-frame `did-fail-load`, `did-stop-loading` and main-frame `did-navigate`; `forget(wcId)` at `destroyed`.
  - `settled` never touches an open dialog: the cancelled attempt fires `did-stop-loading` while the dialog is up.
- **A3, engine threading is three-part.** Mirror `markOperatorNavigation` exactly:
  - `automation/engine.js`: the typedef (~27), the destructure (~135) and the conditional spread (~225, `...(typeof noteAutomationVerb === 'function' ? { noteAutomationVerb } : {})`);
  - `app-lifecycle.js`: the `registerAppLifecycle` destructure (~20) and the `createEngine` dependency (~592);
  - `main.js`: the hand-off (~2381) and the dev chrome engine site (~945);
  - the `nav.js` JSDoc `deps` typedefs in all four ops.

  Add `engine.js` to Files Affected.
- **A4, pins.** Clone `test/unit/download-policy-wiring-invariant.test.js`'s:
  - both-site regexes, the `registerAppLifecycle` hand-off and the `engine.js` spread (~80-107);
  - the per-op `nav.js` order check (~112-125);
  - the neuter test (~260-292).

  The clones are for `noteAutomationVerb`, with `nav.js` order `resolveContents` → internal check → `noteAutomationVerb` → Electron call. Add them to that file or to a sibling `unload-guard-wiring-invariant.test.js`.
- **A5, `onTabLeftFront` is untouched.**
  - `main.js` passes a COMPOSED `revealTabInactive`: `(wcId) => { try { revealGate.tabInactive(wcId) } catch {} try { unloadGuard.tabInactive(wcId) } catch {} }`, with the reveal gate first.
  - Pass it everywhere the reveal gate's `tabInactive` is handed today: `registerTabIpc` (~1652) and `createHtmlFullscreen` (~1172-1178). That covers all six `onTabLeftFront` call sites without touching them.
  - Drop Implementation Guidance step 4.
- **A6, stale records cannot be misattributed.**
  - A pending record (operator or automation) is SINGLE-USE: the first `will-prevent-unload` for the tab consumes it, whatever the outcome.
  - Its TTL is **3 s** (was 10 s).
  - The `stop` verb clears the tab's pending record.
  - Unit cases: a record consumed by one event leaves the second event at DR3; an expired record leaves an event at DR3; a stale automation record past its TTL does not bypass a page-initiated guard.
- **A7, the scenarios are driven through the real listener.** Two halves together prove the chain:
  - **AC3.** The REAL `tab-navigate` handler and a REAL `createUnloadGuard` run together. The fake `wc`'s `goBack`/`loadURL` calls `guard.onWillPreventUnload(event, …)` synchronously, the same call the listener makes.
  - **AC5.** A `guest-wiring.test.js` case runs the REAL `wireTabViewEvents` with a REAL guard and emits `will-prevent-unload` on the fake `wc`. With an automation record noted, it asserts `preventDefault` was called, which proves the listener delegates to `onWillPreventUnload`.
  - **AC4 / DR2.** An engine-level test runs `goBack` through `createEngine` with a real guard and an emitting fake `wc`, and asserts `preventDefault`. This is in addition to the call-order pin.
- **A8, the replay recomputes credentials (accepted).**
  - The replay re-enters `runNavigateVerb` with the original `args`, so `restoreRecordedCredentials` runs again. That is correct: a credential restore applies only while the tab shows the load-failure panel. That document is Chromium's error page, which has no `beforeunload`, so a replay never follows a credential restore.
  - State this in a comment.
- **A9, accepted residual (DR4).** There is no real-input cancel, unlike the reveal gate's stranding rules. If the dialog loses modality (WSLg), navigation on that tab stays blocked for at most 60 s; after that the dialog aborts as Stay. That is bounded, and the rest of the app stays responsive because the dialog is async. Record this in CLAUDE.md's paragraph.
- **A10, probe additions (AC1).** Also record:
  - whether `will-prevent-unload` fires once per attempt when a subframe also has a guard;
  - whether `did-stop-loading` for the cancelled attempt fires before or after the listener returns.
- **A11, docs.** The `docs/mcp-automation.md` note goes with the navigation ops (not the reveal-gate section near ~784-794).

## Verification Steps

- AC1: the probe output pasted (summarized) into the flight log.
- AC2–AC5:
  - `node --test test/unit/unload-guard*.test.js` and the touched nav and `tab-navigate` tests;
  - neuter-checks (remove the `noteAutomationVerb` line at one `createEngine` site; add a second `will-prevent-unload` listener) go red, then revert;
  - record each in the flight log.
- AC6: `npm test` (expect the 8007 baseline plus the new tests, 0 fail), `npm run typecheck`, `npm run lint`, `npm run format:check`, run on the staged tree (`git add` first; do not commit).
- AC7, AC8: read the diff.

## Implementation Guidance

1. **Probe (AC1).** Write `<session-scratch>/unload-probe/main.js` and run it with `node_modules/.bin/electron` under the dev display (`DISPLAY`/`WAYLAND_DISPLAY` as `npm run dev:automation` uses; see `docs/dev-testing.md`).
   - Use a `data:` or local `http` page with a guard, and a `sendInputEvent` mouseDown/mouseUp to give activation.
   - Log each verb's outcome and event order, then `app.exit`.
   - Kill only the PID you started.
2. **`unload-guard.js`.** Electron-free (no `require('electron')`), CJS `// @ts-check`, same style as `reveal-gate.js`.
   - Maps keyed by integer `wcId`, plus a per-window slot map (`WeakMap` keyed on `win`).
   - Every entry point validates its inputs first and never throws.
3. **Replay through the same path.** In `register-tab-ipc.js`, lift the body of the `tab-navigate` handler after the owner/contents lookup into a local function `runNavigateVerb(owner, wcId, wc, verb, args)`. The handler calls it.
   - Each noting branch calls `unloadGuard?.noteOperatorVerb(wcId, () => replay())`, where `replay` re-resolves the owner and contents by `wcId` through the registry. The tab may have moved windows, so use `getTabContents(wcId)` and `registry.getWindowForGuest(wcId)`. If either is gone it does nothing; otherwise it calls `runNavigateVerb` again.
   - The replay must NOT re-raise a dialog for its own attempt. The bypass handles that, because the bypass is armed before the replay runs.
   - The owning-chrome gate already ran for the original IPC. The replay is main's own continuation, not a new IPC, so it is not re-gated. State this in a comment.
4. **`onTabLeftFront`.** Add an `unloadTabInactive` field to its deps object (squawk 0193 shape) and pass it at every call site, beside `revealTabInactive`. Each call is in its own `try`.
5. **Window close.** Find where a window's `close` fans out to the reveal gate, or to per-window teardown in `window-factory.js`, and add `unloadGuard.windowClosed(win)` there in its own `try`. CLAUDE.md: never read `win.*` in `closed`-or-later handlers; use `close`.
6. **Engine threading.** Add `noteAutomationVerb: (wcId) => unloadGuard.noteAutomationVerb(wcId)` beside `markOperatorNavigation` at both `createEngine` sites. In `app-lifecycle.js` it comes through the deps object like `markOperatorNavigation`. Extend the existing grep pin, or add one beside it.
7. **Tests and docs** per the ACs.

## Edge Cases

- **Guard armed, operator presses Back twice quickly.** The second verb aborts the first dialog (Stay) and raises a fresh one.
- **The page removes its guard while the dialog is up.** On Leave, the replay proceeds with no event; the bypass expires unused.
- **A tab moves to another window while asking.** `onTabLeftFront('tab-moved')` aborts the dialog (Stay).
- **`reloadOrLoadEffective`'s empty-history `loadURL` fallback.** It is still covered: it is inside the noted verb.
- **Address-bar `loadURL` promise.** It rejects with ERR_ABORTED on the cancelled attempt; the existing `.catch` logs it, which is acceptable.
- **`chromeNavPending`.** It is set on the first attempt, and the replay sets it again. This is harmless; the existing focus logic reacts to the chrome's blur.
- **An admin `evaluate` on the chrome that clicks Back.** That is the operator's own path (DR1), so a dialog appears. This is the same operator-trust tier note as the local-PDF re-arm.
- **A non-integer `wcId` in the replay closure.** It cannot happen (the closure captures a validated integer), but the guard methods still validate.

## Files Affected

- `src/main/unload-guard.js` (new)
- `src/main/register-tab-ipc.js`
- `src/main/guest-wiring.js`
- `src/main/automation/nav.js`
- `src/main/main.js`
- `src/main/app-lifecycle.js`
- `src/main/window-factory.js` (if the window close fan-out lives there)
- `test/unit/unload-guard.test.js` (new), the wiring invariant (new or extended), the nav and `tab-navigate` tests
- `tests/behavior/beforeunload-navigation.md` and its fixture (new)
- `CLAUDE.md`, `docs/mcp-automation.md`, `docs/dev-testing.md`

## Citation Audit

The following were checked against `main` at `50480a7` on 2026-12-19:
- `tab-navigate` handler at `register-tab-ipc.js:1368`;
- `rearmLocalPdfFor` at `:1336`;
- `reloadOrLoadEffective` at `:1316`;
- `onTabLeftFront` at `:57`;
- tab-close `entry.view.webContents.destroy()` at `:555`;
- `wireTabViewEvents` at `guest-wiring.js:604`;
- `suspendLocalPdfsExceptCurrent` at `:622`;
- `did-stop-loading` sweep at `:1130`;
- `createEngine(getChromeContents` at `main.js:901` and `app-lifecycle.js:561`;
- `showConfirm` at `main.js:819`;
- `nav.js` ops, whole file.

No `will-prevent-unload` or `beforeunload` appears anywhere in `src/`.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
