# Behavior Test: A page's beforeunload guard no longer cancels navigation silently

**Slug**: `beforeunload-navigation`
**Status**: active
**Created**: 2026-12-19 (Mission 27 Flight 1, leg `will-prevent-unload`)
**Last Run**: 2026-12-20-00-04-45 — partial: 5/5 judged pass, step 8 deferred to the HAT (`[by-eye]`), on Electron 45.8.2 (Mission 27 Flight 1 acceptance; [run log](beforeunload-navigation/runs/2026-12-20-00-04-45.md))

## Intent
Verify, on a real Chromium guest, that a page armed with a `beforeunload` guard (armed only after a real click gives it user activation) does not silently swallow navigation: automation's `navigate` / `goBack` / `reload` proceed with no dialog (DR2); the operator's own Back raises one async Leave/Stay confirmation, which times out as Stay when nobody answers (DR1, DR4); a navigation the page starts itself keeps today's behaviour, traced (DR3). Whether Chromium cancels a navigation is a property of the running engine, invisible to the unit suite, so it is observed through the fixture server's request counters and the tab's URL. The trace variable makes each decision observable without reading the native dialog.

**A live run raises a REAL native dialog on the operator's screen for up to 60 s (step 6). Do not click it. Use a client timeout above 60 s for step 6.** The dialog's appearance and the Leave button (replay) are `[by-eye]`/HAT only: a native dialog is outside every automation surface.

## Preconditions
- Goldfinch running via **`GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 GOLDFINCH_UNLOAD_TRACE=1 npm run dev:automation`** (admin tier; trace lines on the app's stdout, captured to a file by the Executor).
- **Apparatus-wiring litmus passed**: the MCP client is bound to *this* instance at admin tier (`getChromeTarget()` returns this instance's chrome `wcId`).
- Fixture server running: `node tests/behavior/fixtures/beforeunload/server.mjs` (`127.0.0.1:8768`; see the file header for `/start`, `/guard`, `/dest`, `/loads`, `/reset`).

## Observables Required
- mcp (`getChromeTarget` / `openTab` / `navigate` / `activateTab` / `click` / `goBack` / `reload` / `enumerateTabs` / `evaluate`, over the loopback MCP client).
- shell (`curl -s http://127.0.0.1:8768/loads`; the app's stdout file for the `[unload-guard]` lines, counted per step from a baseline).
- browser (corroborators: `evaluate(G, "window.__loadId")`, the tab's URL from `enumerateTabs()`).

## Steps

"Arm" = `click(G, 50, 50)` on the guarded page (the injected click is the user activation that makes Chromium honour the guard).

"Baseline" = before each judged action, record the `[unload-guard]` line count **B** of the stdout file (`grep -c '^\[unload-guard\]'`) and, where a navigation is claimed, the page's `window.__loadId` **L**. A step judges only the `[unload-guard]` lines after line B (`grep '^\[unload-guard\]' file | tail -n +$((B+1))`), never the whole file, so an earlier step's line cannot satisfy a later step.

"No dialog" has two observables, both required. (1) Trace: the new lines hold `decision=proceed-automation` and no `decision=asked`. (2) Timing: the navigation completes and the tab URL (`enumerateTabs()`) and `window.__loadId` (it differs from L, since the fixture sets it per response) change within 5 s. `asked` is traced only when a dialog settles, and an unanswered dialog holds the tab for up to 60 s, so a navigation that finishes inside 5 s was not held by one. A native dialog itself is invisible to every automation surface.

| # | Actions | Expected Results |
|---|---------|------------------|
| 1 | **Wiring litmus.** `getChromeTarget()` (record **C**). `curl -s http://127.0.0.1:8768/reset`. | `getChromeTarget()` returns a numeric chrome `wcId`. |
| 2 | (Setup) `openTab("http://127.0.0.1:8768/start")` (record **G**); `activateTab(G)`; then `navigate(G, "http://127.0.0.1:8768/guard")`; wait for `evaluate(G, "location.pathname")` to be `/guard`. Arm. | (empty) |
| 3 | **DR2: MCP goBack leaves a guarded page.** Take the baseline (B, L). `goBack(G)`; wait up to 5 s. | Within 5 s the tab's URL pathname is `/start` and `evaluate(G, "window.__loadId")` differs from L (no dialog: both observables above); after line B the stdout file has exactly one new `[unload-guard]` line, `decision=proceed-automation`, and no `decision=asked`. |
| 4 | **DR2: MCP reload and navigate proceed.** `navigate(G, "http://127.0.0.1:8768/guard")`; wait; Arm. Take the baseline (B, L1); `reload(G)`; wait up to 5 s for `evaluate(G, "window.__loadId")` to differ from L1 (record the new value L2); Arm; `navigate(G, "http://127.0.0.1:8768/dest")`; wait up to 5 s. | Each action completes within 5 s (no dialog: both observables above): the reload changes `__loadId` from L1 to L2, and after the navigate the pathname is `/dest` and `__loadId` differs from L2. `/loads` shows `dest` is `1`; after line B the stdout file has exactly two `[unload-guard]` lines (reload, navigate), both `decision=proceed-automation`, and no `decision=asked`. |
| 5 | (Setup) `navigate(G, "http://127.0.0.1:8768/start")`, then `navigate(G, "http://127.0.0.1:8768/guard")`; wait; Arm. Note the stdout file's `[unload-guard]` line count **N** (the step 6 baseline). | (empty) |
| 6 | **DR1/DR4: the operator's Back asks, and an unanswered dialog times out as Stay.** `evaluate(C, "document.getElementById('back').click()")` (admin chrome evaluate: the operator's own verb path). Do NOT touch the native dialog. Poll the `[unload-guard]` lines after line N for up to 70 s (client timeout above 60 s). | Within 70 s the lines after N gain `[unload-guard] decision=asked outcome=timeout` (and NO `proceed-*` line); after it, `enumerateTabs()` still shows G at `/guard` and `/loads` `guard` is unchanged: the tab stayed. `[by-eye]` while waiting: a native "Leave page?" dialog with Stay (default) and Leave appears over the window. |
| 7 | **DR3: a page-initiated navigation keeps today's behaviour, traced.** Arm; Take the baseline (B, L); `click` the `#go` button (its coordinates from `evaluate(G, "JSON.stringify(document.getElementById('go').getBoundingClientRect())")`). | The tab is still on `/guard` after 3 s and `window.__loadId` still equals L (no navigation happened); `/loads` `dest` did not increase; after line B the stdout file has exactly one new `[unload-guard]` line, `decision=none`. |
| 8 | **[by-eye] Leave replays (HAT).** The operator arms the guard with a real click, presses Back, and chooses **Leave** in the dialog. | The tab goes back to the previous page; the stdout file gains `decision=asked outcome=leave` then `decision=proceed-bypass`. Choosing **Stay** instead leaves the tab and logs `outcome=stay`. |

## Out of Scope
- The dialog's pixels, button focus and placement (Wayland native window): `[by-eye]`/HAT, `captureWindow` composites only the browser window.
- A link the operator clicks inside a guarded page (renderer-initiated; main cannot replay it): the stated DR3 residual, same as step 7.
- Address-bar `loadURL` and reload/hard-reload through the chrome: unit-pinned through the real `tab-navigate` handler (`register-tab-ipc.test.js`); the trace in step 6 exercises the shared path.
- Related: [`local-pdf`](local-pdf.md) (the local-PDF re-arm and sweep that the cancelled attempt also runs).
