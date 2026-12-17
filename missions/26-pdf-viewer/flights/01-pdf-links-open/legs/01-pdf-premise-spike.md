# Leg: pdf-premise-spike

**Status**: completed
**Flight**: [PDF Links Open in the Tab](../flight.md)

## Objective

Measure, on the pinned Electron (45.6.0), what every download and PDF case in the flight's DD7 looks like at the session's `onHeadersReceived` listener and at `will-download`, confirm the two mechanisms the flight rests on (a rewritten response reaches the viewer; a cancelled `download`-link item re-loaded in the same contents reaches the viewer), and record a decision table in the flight log that Leg 2 implements verbatim — with no product code landing; the DD8 fixture endpoints land permanently.

## Context

- Flight design decisions this leg serves: **DD7** (the case list and the pre-made rulings — read them in full in `../flight.md`; they decide what happens after each measurement), **DD8** (fixture endpoints), **DD3** (the ordered `decideDownload` rule list each table row must be mapped onto), **DD5** (app-started downloads), **DD11** (the no-click block and its STOP rules), **DD13** (operator-navigation exemption, built only if this leg shows it is needed), **DD7a** (marker store — baseline; this leg can only show it unnecessary).
- This is the Mission 14 F1 L4 premise-check pattern: enumerated outcomes with rulings decided in advance, measured live before any risky code. Mission 14's own premise check is in `missions/14-web-compat/flights/01-main-process-wiring/flight-log.md` (leg 04 entry) — read it for the instrumentation approach and the apparatus anomalies it hit.
- `DownloadItem` has no request-method or frame accessor (`node_modules/electron/electron.d.ts`, class `DownloadItem`).
- Prior legs: none.

## Inputs

- `src/main/session-runtime.js` — `onHeadersReceived` at `createSessionRuntime` → `session.webRequest.onHeadersReceived((details, callback) => {` (currently line ~233), callback at ~259.
- `src/main/register-download-ipc.js` — `wireDownloadHandler` → `sess.on('will-download', (_event, item, downloadingContents) => {` (currently line ~281); `download-media` handler (~line 100–140); the `internal-downloads-action` `retry` branch (~line 364–375).
- `tests/behavior/fixtures/web-compat/serve.mjs` (482 lines; PDF endpoints at `if (pathname === '/doc.pdf' || pathname === '/doc-attachment.pdf')`, ~line 454; JSONL logging via `--log`, ~line 70–77; `/redirect-302` endpoint exists) and `tests/behavior/fixtures/web-compat/README.md`.
- `scripts/lib/mcp-client.mjs` — `connectAutomation()`, `callTool()`, `parseDevMintLine()`.
- `docs/dev-testing.md` — launch states, key capture, *Attaching a consumer*.

## Outputs

- `tests/behavior/fixtures/web-compat/serve.mjs` — the endpoints below, documented in the file's top comment; `tests/behavior/fixtures/web-compat/README.md` — endpoint list updated.
- The flight log's Leg Progress entry for this leg, containing the **decision table** and the outcome of every pre-made ruling.
- NO change under `src/`, `test/`, `scripts/` or any doc other than the fixture README and the flight log (temporary instrumentation and throwaway patches are removed before landing).

## Acceptance Criteria

- [x] **Fixture endpoints** exist and are curl-verified (status, `Content-Type`, `Content-Disposition`, body start `%PDF` where a PDF): `/doc-octet.pdf`; `/doc-cookie.pdf` (attachment PDF only with the `gf_pdf=1` cookie, else `403`); `/doc-post.pdf` (POST → attachment PDF, GET → `405`); `/file.txt` (`text/plain`, attachment); `/xframe.html` (a page with an `<a download href="/doc.pdf">` link); `/pdf-links.html` with: the cookie; a same-origin `<a download href="/doc-cookie.pdf">`; a POST `<form action="/doc-post.pdf">` with a submit button; a `/file.txt` link; a `target="_blank"` link to `/file.txt`; a button whose click handler calls `window.open('/file.txt')`; a link to `/redirect-302?to=/file.txt`; a button that builds a `blob:` text file and `a.click()`s a `download` link to it immediately, and one that does the same after a 6.5 s `setTimeout`; and query switches `?auto=pdf` / `?auto=txt` (script-click the matching `download` link 1 s after load), `?auto=open` (script `window.open('/file.txt')` 1 s after load, no click), `?auto=nav` (`location.href = '/doc-attachment.pdf'` 1 s after load), `?refresh=1` (meta refresh to `/file.txt`), `?frame=1` (`<iframe src="/doc-attachment.pdf">`), `?frame=redirect` (`<iframe src="/redirect-302?to=/doc-attachment.pdf">`), `?sframe=1` (same-origin `<iframe src="/xframe.html">`), `?xframe=<port>` (`<iframe src="http://localhost:<port>/xframe.html">` — a second fixture instance, cross-origin). Every request lands in the JSONL log with method, path and whether the `gf_pdf` cookie was present (never cookie values). `node --check` passes.
- [x] **Decision table** in the flight log: one row per DD7 case, each listing (where the event fired) `onHeadersReceived` `resourceType`, `method`, `url`, `webContentsId` kind (web tab / popup / chrome / none / other), and `will-download` `downloadingContents` kind and id, `getURL()`, `getURLChain()`, `getMimeType()`, `getFilename()`, `getContentDisposition()`, `getInitiatorOrigin()`, `hasUserGesture()`; plus the DD3 rule (1–12) that decides it and the resulting verdict (`save` / `block` / `divert`). Cases (each one a row; "no event" recorded explicitly where an event did not fire):
  1. inline `/doc.pdf` (navigate); 2. `/doc-attachment.pdf` via a clicked link; 3. `/doc-octet.pdf` via a clicked link; 4. clicked `<a download>` → `/doc-cookie.pdf`; 5. `?auto=pdf` (script-clicked, no gesture); 6. `?auto=txt`; 7. `?sframe=1`, the framed `download` link clicked (MCP `click` at the frame link's coordinates) — same-origin subframe; 8. `?xframe=<port>`, same, cross-origin subframe; 9. clicked POST form; 10. `?frame=1`; 11. `?frame=redirect`; 12. clicked `/file.txt`; 13. clicked `/redirect-302?to=/file.txt`; 14. clicked `target=_blank` `/file.txt`; 15. clicked `window.open` button; 16. `?auto=open`; 17. clicked immediate `blob:` button; 18. clicked 6.5 s `blob:` button; 19. `?refresh=1`; 20. `?auto=nav`; 21. a typed address-bar address `/file.txt` (admin: type into the chrome's `#address` and press Enter — the `tab-navigate` path; bookmarks use the same main-side `loadURL`, recorded as covered by this row); 22. MCP `navigate` to `/file.txt`; 23. the viewer's own Save on a `/doc.pdf` tab (operator click — see Implementation Guidance step 5); 24. media-panel download of `/doc-attachment.pdf` (admin chrome `evaluate`: `await window.goldfinch.downloadMedia({ webContentsId, url })`); 25. Retry of the row-12 record from `goldfinch://downloads` (admin `evaluate` in that page calling its bridge's retry action — `internal-downloads-action` with `retry`); 26. the update installer: recorded as covered by row 25 (`Session.downloadURL` on a session, the same API — `main.js:2293` uses `session.defaultSession.downloadURL`), with that reasoning written in the row.
- [x] **Mechanism (a)**: with a throwaway local patch that applies the DD2 rewrite in `onHeadersReceived`, cases 2 and 3 render in the viewer (capture + `readDom`/`readAxTree` evidence of the viewer surface, page count visible) and fire no `will-download`; no file appears.
- [x] **Mechanism (b)**: with a throwaway local patch that, for case 4, calls `event.preventDefault()` and then — in `setImmediate` — `downloadingContents.loadURL(chain[0], { httpReferrer: <page address> })`, the same tab renders `/doc-cookie.pdf` in the viewer (with patch (a) also in place); the fixture log shows the second request carried the cookie and got no `403`; no file appears.
- [x] **Rulings applied**: the flight log states, for every DD7 pre-made ruling, which branch the measurements selected (rewrite reaches viewer: yes/no; same-tab reload renders: yes/no; any clicked in-page case with `hasUserGesture() === false`; operator navigations' gesture → DD13 built or not; script `window.open` gesture; viewer Save discriminator found or "already showing" only; subframe `<a download>` reports the top tab or not; Retry/installer contents; whether the DD7a marker store stays the baseline). If a STOP ruling fires, the leg does not land: signal `[BLOCKED:<ruling>]` with the evidence.
- [x] **Clean tree**: `git diff --stat -- src test scripts docs CLAUDE.md` is empty; `git status --short` shows only the fixture files, the fixture README and the flight-mission artifacts; temporary log files live under `<session-scratch>` (never in the repo).
- [x] **Gates on the staged tree** (`git add` first): `timeout 600 npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass.

## Verification Steps

- `node --check tests/behavior/fixtures/web-compat/serve.mjs`; start it on a free port with `--log`, `curl -si` each endpoint (with and without the cookie for `/doc-cookie.pdf`, GET and POST for `/doc-post.pdf`), check the log lines.
- The decision table rows are filled from the temporary instrumentation's JSONL output; quote the raw line count per case in the log.
- Mechanisms (a) and (b): capture evidence paths under `<session-scratch>`, referenced (not committed) in the flight log.
- `git diff --stat` / `git status --short` as in the AC.
- The four gates, on the staged tree.

## Implementation Guidance

1. **Fixture first.** Add the endpoints and the page to `serve.mjs` following its existing style (in-memory bodies, `Cache-Control: no-store`, the existing `log()` entry shape extended with `method` and `cookie: true|false`). `/doc-cookie.pdf` reads the `Cookie` request header; the page sets `gf_pdf=1` with `Set-Cookie` (path `/`). Keep the doc-comment at the top current and update the fixture README. Pick a second port for the cross-origin instance (`localhost` vs `127.0.0.1` on a different port — any different origin works).

2. **Temporary instrumentation (removed before landing).** In `onHeadersReceived`, append one JSONL line per response whose URL is on the fixture origin(s) to a file named by an env var you choose (e.g. `GF_SPIKE_LOG`), under `<session-scratch>`: `resourceType`, `method`, `url`, `statusCode`, the `webContentsId`, and its kind. To classify the kind you may temporarily read `webContents.fromId(id)` and its session's `__goldfinchInternal`, and compare against the registry/popup registry — whatever is quickest; it is thrown away. In `will-download`, append the item facts listed in the AC plus `downloadingContents?.id` and kind, at the top of the handler before anything else runs. Do not alter control flow while measuring the 26 cases.

3. **Launch** with the downloads directory isolated: a scratch `XDG_CONFIG_HOME` containing `user-dirs.dirs` with `XDG_DOWNLOAD_DIR="<scratch>/downloads"` (the `web-compat-pdf` spec's precondition), then `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 GF_SPIKE_LOG=<scratch>/spike.jsonl npm run dev:automation` in the background; capture the `AUTOMATION_DEV_MINT` line (`parseDevMintLine`) and attach with `connectAutomation()` env-key scripts (`docs/dev-testing.md` *Attaching a consumer*). Never use the registered `goldfinch-dev` / `goldfinch` MCP servers. Downloads go only to the scratch directory — confirm with `downloadsList`'s `savePath` before the first download case.

4. **Drive the cases** with MCP: `openTab`/`navigate` for loads; `click` (real `sendInputEvent` input — carries user activation) for every "clicked" case — read element coordinates with `evaluate`/`readDom` first; `evaluate` never stands in for a click. Admin chrome tools (`getChromeTarget`, chrome `evaluate`, `typeText`/`pressKey` on the chrome) for case 21; chrome `evaluate` for case 24; open `goldfinch://downloads` (trusted path: admin chrome `evaluate` of the chrome's own open action, or the kebab) and `evaluate` its retry call for case 25 — find the bridge method name in `src/preload/internal-preload.js`. Wait ≥3 s after each case and record "no event" explicitly where nothing fired. Clear `spike.jsonl` between cases or tag lines by case number.

5. **The viewer's Save (case 23) needs the operator.** It is an out-of-process frame; MCP `click` cannot reach it. Leave the app running (background), with a `/doc.pdf` tab active and the instrumentation recording, and signal `[BLOCKED:operator-click]` with one plain instruction for the operator (which window/tab, which button — the viewer toolbar's download/Save icon — and what will happen: a file lands in the scratch downloads folder). The Flight Director relays it and resumes you; then read the log and finish. Do every other case BEFORE this step.

6. **Mechanisms (a) and (b)** — after the 26 cases, apply the throwaway patches, relaunch, run cases 2, 3 and 4 again, record the evidence. Patch (a) is exactly DD2's rewrite (attachment → inline keeping `filename*`/`filename`; generic binary + `.pdf` name → `application/pdf`; mainFrame + GET + 2xx only). Patch (b) is exactly the DD3/DD4 divert action.

7. **Apply the rulings** (flight DD7) to the table and write the outcome of each in the flight log. A STOP ruling → `[BLOCKED:...]`, leave the leg `in-flight`, keep the evidence.

8. **Remove all instrumentation and patches**, verify with `git diff` that `src/` is untouched, stop the app and the fixture servers you started (by their own process/task ids only), then run the gates on the staged tree.

## Edge Cases

- **A case fires `will-download` twice or a request twice** (e.g. a redirect, the viewer streaming): record every line; do not collapse them.
- **The PDF viewer's own internal requests** (the extension frame) appear at `onHeadersReceived`: record their `resourceType`/`url` in the case 1 and case 23 rows — they matter for DD2's scope rule.
- **`hasUserGesture()` or `getInitiatorOrigin()` throws or is missing**: record "throws"/"absent" — DD3 treats it as unknown.
- **Electron's HTML fullscreen / popup handling** intercepts case 15 or 16 (`window.open` → `setWindowOpenHandler` → `open-tab`, `guest-wiring.js` ~line 260–305): the download then arrives on the NEW tab's contents — record which contents id it names and whether that tab exists.
- **`captureWindow` fails transiently** ("chrome window unavailable"): fall back as the `web-compat-pdf` spec's apparatus notes say.
- **A previous dev instance holds the single-instance lock**: the new launch exits 0 silently (`docs/dev-testing.md` launch states) — check for one first and stop only an instance this leg started.

## Files Affected

- `tests/behavior/fixtures/web-compat/serve.mjs` — new endpoints and page (permanent).
- `tests/behavior/fixtures/web-compat/README.md` — endpoint list (permanent).
- `missions/26-pdf-viewer/flights/01-pdf-links-open/flight-log.md` — decision table, ruling outcomes.
- `src/main/session-runtime.js`, `src/main/register-download-ipc.js` — temporary only; byte-identical to `HEAD` at landing.

## Citation Audit

Checked against the working tree on 2026-12-17 (branch `flight/01-pdf-links-open`, base `8173e03`): `session-runtime.js` `onHeadersReceived` at 233 and callback at 259 ✓; `register-download-ipc.js` `will-download` at 281, `download-media` at ~97–140, retry branch at 364–375 ✓; `serve.mjs` PDF endpoint at 454, `--log` parsing at 57–77, 482 lines ✓; `main.js:2293` `defaultSession.downloadURL` (from the flight's design review, not re-opened here) — cited as reasoning only; `guest-wiring.js` `open-tab` sends at 299 and 304 ✓.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
