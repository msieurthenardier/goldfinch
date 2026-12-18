# Leg: local-pdf-spike

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

Measure, on Electron 45.6.0 with temporary instrumentation, every empirical premise Flight 2's design rests on (DD1, DD5, DD9, DD11). Write the decision table, the outcome of every pre-made ruling and the security assessment (DD12) into the flight log. Land the permanent local-PDF fixture generator. No product code lands.

## Context

- The flight's mechanism (DD1): a privileged scheme handled only on the tab's own burner session, serving `<scheme>://<token>/<name>` from a token bound to one path. Nobody knows yet whether Chromium's PDF viewer runs on such an address. The flight STOPs if it does not render under any privilege set.
- Flight 1's download policy (`src/main/pdf-open-policy.js` `decideDownload`) must let the viewer's Save through from a local PDF (DD9; traced at design to rule 5c `viewerSave` → rule 7 `not-http` → save). This leg measures the real `will-download` facts.
- Drag-and-drop (DD5, operator ruling): over a page it is built only with a **main-side witness** of the drop. A guest-reported path is page-chosen and refused as a design. The toolbar / tab-strip drop reads the path with `webUtils.getPathForFile` inside the chrome preload's isolated world, because a `File` passed across `contextBridge` is a clone.
- This host (WSLg) has no Linux file manager installed (`which nautilus thunar pcmanfm nemo dolphin` finds none). A native file drag needs a drag source; see Implementation Guidance step 6.
- Flight 1's spike is the pattern for this leg: `missions/26-pdf-viewer/flights/01-pdf-links-open/legs/01-pdf-premise-spike.md` (instrumentation, isolated downloads, operator click via `[BLOCKED:operator-…]`).

## Inputs

- `src/main/main.js:256` — `protocol.registerSchemesAsPrivileged([` (`goldfinch` `{standard, secure}`, `goldfinch-media` `{stream}`).
- `src/main/app-lifecycle.js:~407-421` — the session-scoped `protocol.handle` pattern (internal session).
- `src/main/media-proxy-handler.js` — the streaming / Range response shape to copy for the throwaway handler.
- `src/main/register-tab-ipc.js` — `tab-create` web branch (web prefs at `:~266-270`, `plugins: true`); the first `loadURL` near `:~394`; the `tab-navigate` verbs (reload, back, forward).
- `src/main/guest-wiring.js:343-374` — `guardNav`, `guardFrameNav`, `PDF_VIEWER_EXTENSION_ID` carve-out.
- `src/main/session-runtime.js` — `onSessionCreated` (Shields' `webRequest` listeners on every burner session; `recordRequest`).
- `src/main/register-download-ipc.js` — `will-download` (`wireDownloadHandler`); `src/main/pdf-open-policy.js:260-299` `decideDownload`; `main.js:~1187` `isWebGuestWcId`.
- `src/preload/chrome-preload.js` (context-isolated chrome preload); `src/preload/guest-bookmark-drop.js:10-30` (the `dragover` hazard notes; `navigateOnDragDrop` "set nowhere in this repo").
- `node_modules/electron/electron.d.ts:~20477` `navigateOnDragDrop`, `:~20897` `webUtils.getPathForFile`.
- `tests/behavior/fixtures/web-compat/serve.mjs:167` `buildFixturePdf()` (in-memory 3-page PDF).
- `scripts/lib/mcp-client.mjs` (`connectAutomation`, `callTool`, `parseDevMintLine`); `scripts/dev-launch.mjs`; `docs/dev-testing.md` (launch states, attaching, single-instance hand-off at `:22-26`).

## Outputs

- `tests/behavior/fixtures/local-pdf/make-fixtures.mjs` + `README.md` (permanent). The script takes one argument, an output directory (refused if it is inside the repo), and writes:
  - `real.pdf`: the `buildFixturePdf()` bytes (import or copy the function; if copied, a comment names the source);
  - `fake.pdf`: plain text, `.pdf` name;
  - `report.txt`: plain text;
  - `UPPER.PDF`: a real PDF;
  - `with space.pdf`: a real PDF;
  - `naïve-ü.pdf`: a real PDF, non-ASCII name;
  - `folder.pdf/`: a directory;
  - `link.pdf`: a symlink to `real.pdf`;
  - `dangling.pdf`: a symlink to a missing file.

  `node --check` passes. No binary is committed.
- The flight log's Leg Progress entry: the **decision table**, every ruling's outcome, and the **security assessment**.
- NO change under `src/`, `test/`, `scripts/`, `package.json`, `build/` or any doc other than the fixture README and the flight log. Temporary instrumentation and throwaway patches are removed before landing.

## Acceptance Criteria

- [ ] **Fixture generator** exists as specified and is verified by running it into `<session-scratch>/fx`, listing the output with types (`ls -la`, `file`), and confirming `real.pdf` starts `%PDF-`.
- [ ] **Viewer on the scheme (DD1).** A burner tab loads a token address served by a throwaway session-scoped handler, built per DD1 (fd opened once, `fstat`, `%PDF-` check, `application/pdf`, `inline`, `Content-Length`, Range/206). The table records, per privilege set tried: render, find, print, scroll, page title, tab favicon, `isWebGuestWcId`, and anything logged to the guest console.
  - Privilege sets: start with `{ standard: true, secure: true, stream: true, supportFetchAPI: true }`. Then try at least the minimal set that still renders, and record the minimal one.
  - **Render**: `captureScreenshot`/`captureWindow` of the viewer with the page count visible, plus `readAxTree`.
  - **Find**: `findInPage` for a word on page 2 reports a match.
  - **Print**: `[by-eye]`. The operator confirms the print dialog opens (Cancel it), or the row records "not attempted".
  - **Scroll**: `scroll` moves to page 2.
  - **Page title and favicon**: what the tab shows.
- [ ] **Guards (DD1).** For the token tab, record whether `will-navigate` / `will-frame-navigate` / `will-redirect` fire, with URL and `isMainFrame`, for each of:
  - main's first `loadURL`;
  - `reload()`;
  - `goBack()`/`goForward()` across an http page and the token page;
  - an in-page `#page=` change (`did-navigate-in-page`);
  - any viewer subframe navigation to the token address.

  Also record whether an **http page** (fixture) is refused navigating its top frame and an iframe to the token address. Run it with the scheme registered and the handler live in a different burner, and record what fails and where: guard, missing handler, or renderer block.
- [ ] **Shields (DD1).** Record whether the burner session's `webRequest` listeners (`onBeforeRequest`, `onHeadersReceived`, and whatever `recordRequest` hangs off) see any request to the scheme, and what the privacy panel's first-party / counts state reads for the tab (`evaluate` the chrome's privacy state or the panel DOM).
- [ ] **Save (DD9).** The viewer's Save on the token tab is clicked by the operator (`[BLOCKED:operator-click]`, below). The table records:
  - every `will-download` fact, captured before anything else runs: `downloadingContents` id and kind, `getURL()`, `getURLChain()`, `getMimeType()`, `getFilename()`, `getContentDisposition()`, `getInitiatorOrigin()`, `hasUserGesture()`;
  - whether the download request reached the throwaway handler (handler log line);
  - the `decideDownload` rule that decided it, with the trace reason (`GOLDFINCH_DOWNLOAD_TRACE=1`);
  - the file that landed in the isolated downloads folder (name, size, `%PDF-` start).

  Then the **`blob:` case**. If the viewer offers an edit or annotation mode in this build, the operator makes one mark and Saves, on the token tab AND on an http `/doc.pdf` tab; the row records the facts and the verdict. Otherwise the row records "no edit mode in this build".
- [ ] **Drop witness (DD5).** Record what main and the guest see for a native FILE drag of `real.pdf`:
  - over a web page (the fixture's `/` page, which does not handle drops);
  - over a page that handles drops (a throwaway fixture page or `evaluate`-installed `dragover`/`drop` listeners that `preventDefault`);
  - over the chrome's tab strip and toolbar.

  Candidates:
  - **(a)** Today's build. Any main-side event at all: guest `input-event` types, `will-navigate`, `did-start-navigation`, `console-message`.
  - **(b)** A throwaway patch setting `navigateOnDragDrop: true` on the web-guest prefs, observing `will-navigate` (`preventDefault` it in the patch) for the file drop. Record the URL, initiator/`isMainFrame` details, and whether it fires when the page handled the drop.
  - **(c)** For (b), the **spoof check**. Does page script reach the same event with a `file:` URL, and if so, can it be told apart? Try each of:
    - `location.href = 'file:///…/real.pdf'`;
    - a clicked link to it;
    - `window.open` of it;
    - an iframe `src` of it;
    - a dropped URL-text or link drag (also record what an http link or text drop does under (b), because `guardNav` would admit http(s)).
  - **(d)** The chrome-side path. A throwaway isolated-world listener in `chrome-preload.js` logs `webUtils.getPathForFile(file)` for a `Files` drop on the strip and toolbar, and whether the existing tab-strip and bookmarks-bar `dragover` handlers interfere.

  Record page-visible side effects (cursor, page drop overlay) for each candidate.
- [ ] **Intake (DD11).** With the app running, `node scripts/dev-launch.mjs <scratch>/fx/real.pdf` (same profile env) hands its argv to the running instance. A throwaway log line in `second-instance` records the argv, with the scratch path rewritten to `<session-scratch>` in the flight log. The table also records what the second launch prints and its exit code.
- [ ] **`xdg-mime` (DD6).** Run only with `XDG_CONFIG_HOME` and `XDG_DATA_HOME` pointed at scratch directories:
  - `xdg-mime query default application/pdf` (before);
  - `xdg-mime default goldfinch.desktop application/pdf` (with a scratch `goldfinch.desktop` placed in `$XDG_DATA_HOME/applications`);
  - the query again;
  - which file was written.

  The operator's real config is untouched; confirm by comparing `~/.config/mimeapps.list` before and after (hash, not content).
- [ ] **Rulings applied** — the flight log states which branch each pre-made ruling selected:
  - DD1: renders / find / Save outcome, the minimal privilege set, and whether a second subframe carve-out is needed;
  - DD5: witness found (which), or no witness → toolbar only;
  - DD9: Save saves, and by which rule; the `blob:` row.

  If DD1's STOP fires (no render under any privilege set), or Save cannot save at all, the leg does not land. Signal `[BLOCKED:<ruling>]` with the evidence.
- [ ] **Security assessment** in the flight log: for each of a web page (any jar), a local non-PDF, and a second local-PDF tab, what it can reach under DD1–DD5 as measured, with a measured row cited for each claim. Also state DD12 probes 1–9, each as "measured here", "unit-testable in Leg 2", or "behavior step".
- [ ] **Clean tree**:
  - `git diff --stat -- src test scripts docs CLAUDE.md package.json build` is empty;
  - `git status --short` shows only the fixture files and the flight artifacts;
  - temporary logs, scratch apps and fixture output live under `<session-scratch>`, never in the repo.
- [ ] **Gates on the staged tree** (`git add` first): `timeout 600 npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, all passing.

## Verification Steps

- Run `node --check` on the generator, generate into scratch, then `ls -la` and `file`.
- Fill each table row from the instrumentation's JSONL; quote the line count per case.
- Evidence (screenshots, AX trees, logs) goes under `<session-scratch>`, referenced by name in the flight log, never committed.
- Run the `git diff`, `git status` and `~/.config/mimeapps.list` hash checks as in the ACs.
- Run the four gates on the staged tree.

## Implementation Guidance

1. **Fixture generator first** (the one permanent output). Keep it dependency-free.
2. **Temporary instrumentation** (all removed before landing). These must not alter control flow, except where a candidate below says otherwise:
   - One JSONL logger, enabled by an env var you choose (e.g. `GF_SPIKE_LOG=<session-scratch>/spike.jsonl`).
   - Hooks at the top of `will-download`, `second-instance`, and each guest's `will-navigate` / `will-frame-navigate` / `will-redirect` / `did-navigate` / `did-navigate-in-page` / `did-start-navigation` / `input-event`.
   - A burner session's `webRequest` path, and the throwaway handler.
3. **Throwaway mechanism.**
   - Add the scheme (e.g. `goldfinch-file`) to the `registerSchemesAsPrivileged` array, with the privilege set under test; changing it needs a relaunch.
   - Add a trigger that makes a burner tab load a token address, e.g. main watches for a web tab that commits `about:blank#gf-spike=<abs path>`. Then it installs the handler on that tab's session (`try`-wrapped), mints a random token bound to the path, and calls `loadURL('<scheme>://<token>/<basename>')`. Any trigger reachable from an admin MCP session works: open a burner tab via the chrome, then `navigate` it.
   - Record that the trigger is throwaway. Product intake is Leg 2.
4. **Launch with downloads isolated.** Use a scratch `XDG_CONFIG_HOME` with `user-dirs.dirs` setting `XDG_DOWNLOAD_DIR="<scratch>/downloads"`, then run `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 GOLDFINCH_DOWNLOAD_TRACE=1 GF_SPIKE_LOG=… npm run dev:automation` in the background.
   - Capture the `AUTOMATION_DEV_MINT` line and attach with `connectAutomation()` env-key scripts. **Never use the registered `goldfinch-dev` / `goldfinch` MCP servers.**
   - Confirm `downloadsList`'s `savePath` is in scratch before Save.
   - Start the web-compat fixture (`serve.mjs`, free port, `--log`) for the http comparisons.
5. **Measure everything automatable first**: render, find, scroll, guards, Shields, the spoof checks in (c) that need no drag, intake, and `xdg-mime`.
6. **Operator steps, batched into ONE `[BLOCKED:operator-steps]`.** Leave the app running and give one numbered list of plain instructions (which window, which tab, what to click or drag, what will happen):
   - (i) click the viewer's Save on the token tab;
   - (ii) the edit-mode `blob:` Save, if the build has an edit mode;
   - (iii) open, then Cancel, the print dialog;
   - (iv) the drags for candidates (a)/(b)/(d).

   **A drag source is needed.** This host has no file manager, so build a throwaway scratch Electron app under `<session-scratch>` (not the repo). It uses the repo's `node_modules/electron` and shows a window with an element whose `dragstart` calls `webContents.startDrag({ file: <scratch>/fx/real.pdf, icon })`, plus a second element for `report.txt`. The operator drags from that window onto Goldfinch.

   Run candidate (b) needs a relaunch with its patch: do the (a)/(d) drags first, then relaunch with (b) and ask for the (b) drags in a second `[BLOCKED:operator-steps]`. The Flight Director relays each list and resumes you with the operator's report. If the operator cannot drag at all on this host, record "no drag possible on WSLg" for the drag rows. DD5's ruling then defaults to no witness / toolbar-only, with the toolbar drop verified in the Windows HAT.
7. **Apply the rulings**, write the table and the security assessment.
8. **Remove all instrumentation and patches.** Verify `src/` against `HEAD` with `git diff`. Stop the app, the fixture servers and the scratch drag-source app you started (by their own pids only). Then run the gates on the staged tree.

## Edge Cases

- **`protocol.handle` on a burner session throws** (session not yet created or scheme not registered): record it; try installing at `session-created` vs at tab create.
- **The viewer fetches the PDF more than once, or with Range**: log every handler call (method, Range header, status).
- **`hasUserGesture()` / `getInitiatorOrigin()` throws or is absent**: record "throws"/"absent" (DD9 treats it as unknown → save).
- **A previous dev instance holds the single-instance lock**: the new launch exits 0 silently. Check first; stop only an instance this leg started. The intake case DEPENDS on a running instance, by design.
- **`captureWindow` fails transiently**: retry once, then fall back to `captureScreenshot` of the tab.
- **WSLg cannot carry the drag**: see step 6's fallback.
- **The throwaway trigger leaks a path into a log**: logs live in scratch; the flight log writes paths as `<session-scratch>/…`.

## Files Affected

- `tests/behavior/fixtures/local-pdf/make-fixtures.mjs`, `tests/behavior/fixtures/local-pdf/README.md`: new, permanent.
- `missions/26-pdf-viewer/flights/02-local-pdf-viewer/flight-log.md`: the decision table, ruling outcomes and security assessment.
- `src/main/main.js`, `src/main/register-tab-ipc.js`, `src/main/guest-wiring.js`, `src/main/register-download-ipc.js`, `src/main/session-runtime.js`, `src/main/app-lifecycle.js`, `src/preload/chrome-preload.js`: temporary only; byte-identical to `HEAD` at landing.

## Citation Audit

Checked on 2026-12-17 against branch `flight/02-local-pdf-viewer` (base `03fd150`):
- `main.js:256` `registerSchemesAsPrivileged`: ✓.
- `main.js:1187` `isWebGuestWcId`: ✓.
- `guest-wiring.js:14` `PDF_VIEWER_EXTENSION_ID`: ✓.
- `guest-wiring.js:373-374` guard registrations: ✓.
- `serve.mjs:167` `buildFixturePdf`: ✓.
- `electron.d.ts:20477` `navigateOnDragDrop`: ✓.
- `guest-bookmark-drop.js:26`, "set nowhere in this repo": ✓.
- `app-lifecycle.js:~407-421`, `register-tab-ipc.js:~266-394`, `pdf-open-policy.js:260-299`: line numbers from the flight's design reviews, approximate (`~`).
- No Linux file manager on this host: checked with `which`.

---

## Post-Completion Checklist
Completion steps (status transitions, flight-log update, checking off in the parent flight, and commit) are Flight Control protocol, driven by the execution workflow. They are not repeated here.
