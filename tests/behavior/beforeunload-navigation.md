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
- shell (`curl -s http://127.0.0.1:8768/loads`; the app's stdout file for the `[unload-guard]` lines).
- browser (corroborators: `evaluate(G, "window.__loadId")`, the tab's URL from `enumerateTabs()`).

## Steps

"Arm" = `click(G, 50, 50)` on the guarded page (the injected click is the user activation that makes Chromium honour the guard).

| # | Actions | Expected Results |
|---|---------|------------------|
| 1 | **Wiring litmus.** `getChromeTarget()` (record **C**). `curl -s http://127.0.0.1:8768/reset`. | `getChromeTarget()` returns a numeric chrome `wcId`. |
| 2 | (Setup) `openTab("http://127.0.0.1:8768/start")` (record **G**); `activateTab(G)`; then `navigate(G, "http://127.0.0.1:8768/guard")`; wait for `evaluate(G, "location.pathname")` to be `/guard`. Arm. | (empty) |
| 3 | **DR2: MCP goBack leaves a guarded page.** `goBack(G)`; wait up to 5 s. | The tab's URL pathname is `/start`; no dialog was raised; the stdout file has a new line `[unload-guard] decision=proceed-automation` and no `decision=asked`. |
| 4 | **DR2: MCP reload and navigate proceed.** `navigate(G, "http://127.0.0.1:8768/guard")`; wait; Arm; `reload(G)`; wait for `evaluate(G, "window.__loadId")` to change; Arm; `navigate(G, "http://127.0.0.1:8768/dest")`; wait. | `/loads` shows `dest` is `1`; the tab's pathname is `/dest`; the stdout file has two further `decision=proceed-automation` lines (reload, navigate) and still no `decision=asked`. |
| 5 | (Setup) `navigate(G, "http://127.0.0.1:8768/start")`, then `navigate(G, "http://127.0.0.1:8768/guard")`; wait; Arm. Note the stdout file's line count **N**. | (empty) |
| 6 | **DR1/DR4: the operator's Back asks, and an unanswered dialog times out as Stay.** `evaluate(C, "document.getElementById('back').click()")` (admin chrome evaluate: the operator's own verb path). Do NOT touch the native dialog. Poll the stdout file for up to 70 s (client timeout above 60 s). | Within 70 s the file gains `[unload-guard] decision=asked outcome=timeout` (and NO `proceed-*` line); after it, `enumerateTabs()` still shows G at `/guard` and `/loads` `guard` is unchanged: the tab stayed. `[by-eye]` while waiting: a native "Leave page?" dialog with Stay (default) and Leave appears over the window. |
| 7 | **DR3: a page-initiated navigation keeps today's behaviour, traced.** Arm; `click` the `#go` button (its coordinates from `evaluate(G, "JSON.stringify(document.getElementById('go').getBoundingClientRect())")`). | The tab is still on `/guard` after 3 s; `/loads` `dest` did not increase; the stdout file gains `[unload-guard] decision=none`. |
| 8 | **[by-eye] Leave replays (HAT).** The operator arms the guard with a real click, presses Back, and chooses **Leave** in the dialog. | The tab goes back to the previous page; the stdout file gains `decision=asked outcome=leave` then `decision=proceed-bypass`. Choosing **Stay** instead leaves the tab and logs `outcome=stay`. |

## Out of Scope
- The dialog's pixels, button focus and placement (Wayland native window): `[by-eye]`/HAT, `captureWindow` composites only the browser window.
- A link the operator clicks inside a guarded page (renderer-initiated; main cannot replay it): the stated DR3 residual, same as step 7.
- Address-bar `loadURL` and reload/hard-reload through the chrome: unit-pinned through the real `tab-navigate` handler (`register-tab-ipc.test.js`); the trace in step 6 exercises the shared path.
- Related: [`local-pdf`](local-pdf.md) (the local-PDF re-arm and sweep that the cancelled attempt also runs).
