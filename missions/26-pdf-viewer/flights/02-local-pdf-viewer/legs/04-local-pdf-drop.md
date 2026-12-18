# Leg: local-pdf-drop

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

Dragging a `.pdf` file from the operating system onto Goldfinch's own chrome — the tab strip, the toolbar, the bookmarks bar, or a chrome panel shown in the page slot (welcome, load failure, crash) — opens it in a new tab, exactly as an OS-handed file does. It gets a fresh burner and the same handle → `tab-create` path that Legs 2–3 built.

A dropped non-PDF opens nothing. A drop over a web page stays entirely the page's: Leg 1 found no main-side witness, so DD5's ruling is "toolbar / tab strip only".

## Context

- **DD5 (flight.md):**
  - The chrome preload registers the `Files`-typed `dragover`/`drop` listeners itself. `webUtils.getPathForFile` must receive the ORIGINAL `File`, and a `File` passed across `contextBridge` is a clone.
  - The preload sends the paths on ONE literal channel, class `gate.chrome`, which is a new `ipc-channel-table.js` row (213 → 214). No bridge method is added.
  - Main re-validates the paths exactly as DD4 does.
  - The tab-reorder and bookmark drag handlers must be unaffected.
- **Leg 1, flight-log row 18:** `dragenter`/`dragover` events carrying `Files` DO reach the chrome view (tab row and welcome surface) with `defaultPrevented: false`. No `drop` ever fired, because nothing in the chrome `preventDefault`s a `Files` `dragover`.
  - On this host no cross-application drag completes at all; a Linux and a Windows Chrome control failed the same way.
  - So **a real OS drop is verified only in the Windows HAT (Leg 6).** Here it is unit-tested, plus a live refusal check.
- **The chrome view** is `contextIsolation: true`, `nodeIntegration: false`, `sandbox: false` (`window-factory.js:266-276`). `webUtils` is available from `require('electron')` in such a preload (`electron.d.ts:~27167`). The preload already `require`s `../shared/*` (`chrome-preload.js:7-8`), so a pure CJS helper in `src/preload/` or `src/shared/` can be required there and unit-tested under `node --test`.
- **Existing document-level drag listeners in the chrome.** Each returns at once unless its OWN MIME type is present; a `Files` drag carries none of them:
  - `tab-controller.js:757` `dragover` and `:792` `drop` (`TAB_DND_MIME = 'application/x-goldfinch-tab'`, `:750`);
  - `bookmarks-bar.js:925` `dragover` and `:990` `drop` (`BOOKMARK_DND_MIME`).

  The menu-overlay sheet (`menu-overlay.js:261,290`) is a separate view and is not reached.
- **Intake reuse.** `app-lifecycle.js:~306-326` `pushLaunchFiles(target, files)` registers handles under `target.win.id` and pushes `open-local-pdfs` through `queueChromeSend`. `admitLaunchFiles(candidates)` (`:~344`) is the filter plus admit, including Leg 3's `%PDF-` check. Leg 3's `external-urls-controller.js` already opens whatever `open-local-pdfs` delivers. **So the drop needs no new chrome-side opening code:** main admits the dropped paths and pushes them to the SENDER's own window.
- **What a page can and cannot do.** The sender must be a chrome view (`gate.chrome`), and a guest never reaches it. A `File` built by script has no path (`getPathForFile` answers `''`, `electron.d.ts:~20889-20892`); an empty path is dropped in the preload and refused again in main.
  - **Stated residual (design review, 2026-12-18):** a page CAN put a `File` from its own `<input type=file>` into a drag it starts, and `getPathForFile` returns that file's real path. If the operator then drags that page-started drag onto the chrome, that path is admitted like any other dropped file: `.pdf`, `%PDF-`, regular file, fresh burner. The page learns nothing (it already had the file), and the operator performed the drag. Accepted and recorded in the security assessment.
  - Whether a guest-started drag can be delivered to the chrome view of the same window is unmeasured (WSLg). Note it for the Windows HAT.
- **The hazard this closes (design review).** The chrome view has no `will-navigate` of its own, and the catch-all in `app-lifecycle.js:204-217` explicitly ALLOWS `file:` for non-guest contents (`ALLOWED_NONGUEST_SCHEMES`). So a `Files` drop that reached the chrome's default action could navigate the chrome to `file://`. Leg 1 saw no drop only because nothing prevented `dragover` and WSLg completes none, and Windows is unmeasured. The new `preventDefault` on a `Files` `dragover`/`drop` closes this for every `Files` drag the listener accepts. A `Files` drag that also carries the tab or bookmark type keeps the old default, which is accepted and stated.

## Inputs

- `src/preload/chrome-preload.js` (top-level `require`s at `:6-8`; `ipcRenderer.send('<literal>')` style at `:15-17`)
- `src/main/app-lifecycle.js` (`pushLaunchFiles`, `admitLaunchFiles`, `deliverLaunchFiles`)
- `src/main/launch-files.js` (`filterLaunchFiles`, `admitLaunchFile`)
- `src/main/app-lifecycle.js:372-375`: `gate.chrome.handle('window-boot-config', …)` with `gate.requireChrome(event)`. The new registration goes here, beside it, because `admitLaunchFiles` (`:241`) and `pushLaunchFiles` (`:~306`) are closures in `registerAppLifecycle`. `registerBrowserIpc` (`main.js:1508`) runs before it (`main.js:2366`) and holds neither dependency.
- `src/main/ipc-channel-table.js` and `test/unit/ipc-gate-invariant.test.js:45` (`EXPECTED_CHANNELS = 213`)
- `test/unit/preload-channel-literals.test.js`
- `src/renderer/chrome/tab-controller.js:750-800` and `src/renderer/chrome/bookmarks-bar.js:914-1000`, read only, to prove non-interference
- Electron 45.6.0 `webUtils.getPathForFile` (`node_modules/electron/electron.d.ts`)

## Outputs

- **A pure drop helper** (CJS, for example `src/preload/chrome-file-drop.js`, required by the chrome preload), with its unit tests.
- **The chrome preload:** the two document-level listeners and one literal send.
- **Main:** one `gate.chrome.on('chrome-drop-files', …)` registration IN `app-lifecycle.js`, calling `admitLaunchFiles` then `pushLaunchFiles`. It needs no `main.js` threading. The channel name is final in implementation, but it must be one literal. Also one table row and the count updated to 214.
- **Tests, `CLAUDE.md`, `docs/dev-testing.md`**, and the `local-pdf` spec step marked HAT.

## Acceptance Criteria

1. **Preload listeners** (`chrome-preload.js`, document level, registered once at preload time):
   - **`dragover`:** acts ONLY when `e.dataTransfer.types` includes `'Files'` AND includes neither the tab nor the bookmark MIME (both names are copied as literals and drift-guarded against the controllers' constants). It then calls `preventDefault()` and sets `dropEffect = 'copy'`. Otherwise it returns without touching the event.
   - **`drop`:** the same type gate. It calls `preventDefault()`, then takes at most the FIRST 20 `File`s (capped before any native call) and calls `webUtils.getPathForFile(file)` for each inside its own `try`, so one throw skips that file and never aborts the loop. It keeps non-empty strings only, and if any remain it sends them on the literal channel as `{ paths: [...] }`.
   - **Nothing reaches the page world:** no `contextBridge` method, no path or `File` in the main world, and no logging of a path.

   The decision ("is this a file drag", "which paths") lives in the pure helper, taking `types`, `files` and an injected `getPathForFile`. The preload is a thin caller.

2. **Main** (`gate.chrome`, one-way `.on`). The handler:
   - resolves the sender's own window record through the gate (`requireChrome`), and does nothing without one;
   - requires a plain object with an array `paths`, rejecting a non-array before reading. Non-strings are dropped before any comparison;
   - caps the list at 20;
   - runs the SAME filter and admit as OS intake (the platform-absolute rule, no control characters, `.pdf`, regular file after following a link, `%PDF-` magic);
   - calls the same `pushLaunchFiles(record, files)`. Handles are registered under the sender's window, and `open-local-pdfs` goes to that window's chrome.

   **No duplicated admit logic.** The registration lives in `app-lifecycle.js` and calls the SAME `admitLaunchFiles` and `pushLaunchFiles` closures. A source-scan pin asserts both calls in the handler. A drop is a post-boot chrome event, and `queueChromeSend` boot-gates anyway. Refusals log a count only, never a path.

   Unit tests go through a real gate (`makeTestGate`), and must cover:
   - a guest sender, a sheet sender and a null frame are refused;
   - a non-array `paths`, an array of objects, and an empty array;
   - 25 paths (capped);
   - `fake.pdf`, `report.txt`, a directory and a relative path give no push;
   - one real PDF gives one push to the sender's chrome with one handle under its window id.

3. **Channel table.**
   - One new row under `chrome`; `EXPECTED_CHANNELS` becomes 214, and CLAUDE.md's "213 rows" becomes 214 in the same change.
   - `preload-channel-literals.test.js` scans GUEST preloads only (`GUEST_SOURCES`, `:24`, compared against the `tab-guest` class), so do NOT add the chrome preload to it. Instead, a small separate source scan asserts the chrome preload's drop send is one string literal equal to the new table row's name.
   - `ipc-gate-invariant.test.js` stays green.

4. **Non-interference** with the shared mechanism, the chrome's document drag listeners. Unit or fake-DOM tests show:
   - a tab drag (`TAB_DND_MIME`) and a bookmark drag (`BOOKMARK_DND_MIME`) are ignored by the new listeners, so `defaultPrevented` is left to the owning handler;
   - a link or text drag from a page (`text/uri-list`, `text/plain`, no `Files`) is ignored;
   - a `Files` drag that ALSO carries a tab or bookmark type is ignored, because the owning handler wins;
   - one `getPathForFile` throw among three files: the other two are sent;
   - main, through the real filter: `paths` given as an object, and an array holding an array and an object, are refused or dropped before any comparison.

   Only `dragover` and `drop` are listened for, not `dragenter`, matching the existing handlers. Listener order against the controllers' document listeners does not matter, because the gates are mutually exclusive.

   The existing `tab-controller` and `bookmarks-bar` drag suites stay green and unchanged.

5. **Behavior spec.** `tests/behavior/local-pdf.md` gains a step: "Drag `real.pdf` from the file manager onto the tab strip → a new tab shows it; drag `report.txt` → nothing opens." It is marked `[by-eye]`/HAT (Windows). The Leg 6 HAT checklist must carry: a PDF on the tab strip, a non-PDF, a folder, several PDFs at once, a drop on the welcome panel, a drop over a page (opens nothing; the chrome does not navigate), a drop over an open sheet, and a page-started drag dragged to the tab strip. It is also and the spec's Out of Scope notes that WSLg cannot complete a cross-application drag (Leg 1, row 18). A drop over a web page is listed as "stays the page's: Goldfinch opens nothing".

6. **Live check** (dev launch, admin + dev-mint, isolated downloads; the operator's standing rules apply). WSLg cannot produce a real OS drop, so check only what is observable:
   - (a) A chrome `evaluate` dispatches a synthetic `dragover` + `drop` carrying a script-built `File` named `x.pdf` onto `#tabs`. The census tab count is unchanged. **This proves only the empty-path refusal**, not that the listener ran: real-path handling is proven by the unit tests (injected `getPathForFile`, real gate). The preload does NOT check `isTrusted`. Only an admin `evaluate` can dispatch into the chrome, and an empty path is refused anyway; a trust check would make 6(a) test a different refusal (FD decision, recorded).
   - (b) An admin chrome `evaluate` cannot reach `webUtils` or the new channel from the main world. It shows `typeof require === 'undefined'` in the main world. That the bridge exposes no method for the channel is proven by a unit source scan of `chrome-preload.js`'s `contextBridge` object, not live.
   - (c) A real tab drag between positions still reorders. Drive it with `dragPointer` if it reaches native DnD; otherwise say so and rely on the unit suite.
   - (d) The census, `captureWindow` and the existing local-PDF intake (`dev-launch.mjs real.pdf`) still work after the change.

   Record the results in the flight log, and stop only the processes you started.

7. **Docs.**
   - **CLAUDE.md:** extend the local-PDF bullet with the drop path. Cover the preload's own listeners (`Files` only, the tab and bookmark types excluded), `getPathForFile` in the isolated world, the one `gate.chrome` channel, main reusing intake (registered in `app-lifecycle.js`), the `file:` default-navigation hazard it closes, the page-started-drag residual, and "a drop over a page is the page's; there is no main-side witness".
   - **`docs/dev-testing.md`:** WSLg cannot drop across applications; verify on Windows.
   - **README:** add "or drag a PDF onto the tab strip" to Leg 3's paragraph.

8. **Gates on the staged tree** (`git add` first): `timeout 600 npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` all pass. `renderer.js` is untouched, and the evaluate seam stays at 41.

## Verification Steps

- Run `timeout 600 npm test`, and name the new and extended suites in the flight log.
- Neuter-verify the drift guard on the two MIME literals and the "no duplicated admit" pin (a source scan that the handler calls the shared intake function), then revert.
- Live check per AC 6.

## Implementation Guidance

1. **The pure helper and its tests** (types gate, path extraction, cap, empty-path drop).
2. **The main intake function and registration, with the table row**, then the gate tests.
3. **The preload listeners and the literal send.**
4. **Non-interference tests and the drift guard.**
5. **Docs and the spec step, then the live check** in `<session-scratch>/f2l4`.

## Edge Cases

- **Several files in one drop:** all admitted PDFs open; all but the last open in the background (Leg 3 controller behavior).
- **A folder dropped:** `getPathForFile` gives a directory path, and `admitLaunchFile` refuses it.
- **A drop onto a chrome panel in the page slot** (welcome, load failure, crash): the drop is in the chrome document, so it opens. This is intended: there is no page there.
- **A drop while a menu sheet is open:** the sheet is its own view and does not take `Files` drops. A drop over the sheet does nothing; record whether that is observed on Windows.
- **A drop onto a window whose chrome is crash-paused:** `queueChromeSend` drops the push, and the handles stay until window close (Leg 2 behavior).
- **A file whose name ends `.PDF`:** admitted (case-insensitive).

## Files Affected

- **New:** `src/preload/chrome-file-drop.js` (name per implementation) and `test/unit/chrome-file-drop.test.js`.
- **Modified:**
  - `src/preload/chrome-preload.js`
  - `src/main/app-lifecycle.js`
  - `src/main/ipc-channel-table.js`
  - `test/unit/ipc-gate-invariant.test.js`
  - a new or extended source-scan test for the chrome preload's literal send and bridge
  - `test/unit/app-lifecycle.test.js`
  - `tests/behavior/local-pdf.md`
  - `CLAUDE.md`
  - `docs/dev-testing.md`
  - `README.md`

## Citation Audit

Checked 2026-12-18 against the working tree (Legs 1–3 staged):
- `window-factory.js:270-273` ✓
- `chrome-preload.js:6-8,15-17` ✓
- `tab-controller.js:750,757,792` ✓
- `bookmarks-bar.js:925,990` ✓
- `menu-overlay.js:261,290` ✓
- `register-browser-ipc.js:145` ✓
- `ipc-gate-invariant.test.js:45` ✓
- `app-lifecycle.js` `pushLaunchFiles`/`deliverLaunchFiles`/`intakeLaunchFiles` ✓ (`~306-351`)
- flight-log Leg 1 row 18 ✓

**Design review** (Developer, Sonnet, 2026-12-18): approve with changes. Applied:
- (high) The registration moves into `app-lifecycle.js`. `admitLaunchFiles` and `pushLaunchFiles` are closures there, and `registerBrowserIpc` runs earlier. FD-verified at `:241` and `:372-375`.
- (high) The literal-send coverage is a new scan, because `preload-channel-literals` is guest-only. FD-verified (`GUEST_SOURCES`, `:24`).
- The page-started-drag residual is stated, not claimed away.
- 6(a) is scoped to the empty-path refusal, with no `isTrusted` check.
- 6(b)'s bridge half moves to a source scan.
- The `file:` default-navigation hazard is noted. FD-verified (`ALLOWED_NONGUEST_SCHEMES`, `app-lifecycle.js:204`).
- The cap comes before the native calls, with a per-file `try`.
- The HAT checklist items are listed.

There is no second cycle: the changes relocate wiring and narrow claims, with no new design. Leg 4 → ready.

