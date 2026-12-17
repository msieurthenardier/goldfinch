# Flight: PDF Links Open in the Tab

**Status**: completed
**Mission**: [PDFs Open in Goldfinch](../../mission.md)

## Contributing to Criteria

- [x] Following a link to a PDF opens it in the tab whether the server marked it viewable, marked it as an attachment, sent it as generic binary with a `.pdf` name, or the link asked to download it (a form-posted download and an in-page `blob:`/`data:` PDF keep saving); no copy lands in the downloads folder unless the operator saves it.
- [x] From a PDF open in a tab, the operator can still save it to disk, and every other download the operator starts with a click — non-PDF files, the media panel's download, a download's Retry, the update installer — saves exactly as it does today. *(The viewer's Save click itself is `[by-eye]` — carried to the Flight 2 HAT, see Verification.)*
- [x] A download a web page starts without the operator's click — of any file type — is blocked: nothing is saved, and a `download` link cannot make the page replace itself. *(A page that NAVIGATES itself to a PDF without a click still shows it — that is a navigation, not a download, as it is for inline PDFs today; DD2.)*
- [x] ~~With the setting off, every PDF case above downloads exactly as it did before this mission.~~ Retired at this flight's planning (operator ruling 2026-12-16: no setting).

---

## Pre-Flight

### Objective

A PDF reached by the operator's click on a web page opens in Chromium's built-in viewer in the tab — in the session it was reached from — even when the server asks for a download (`Content-Disposition: attachment`), sends it as generic binary with a `.pdf` name, or the link carries the HTML `download` attribute. Nothing lands in the downloads folder unless the operator saves from the viewer. A download a page starts WITHOUT the operator's click is blocked, whatever its type, silently (holding pattern; mission Known Issues). Form-posted PDF downloads, frame-embedded attachment PDFs, in-page `blob:`/`data:` PDFs and non-PDF files the operator clicked save exactly as today, and so does every download the app starts itself (media panel, Retry, update installer). There is no setting.

### Open Questions

- [x] Interception point → DD2 (response headers for navigations) + DD3 (`will-download` for `download`-attribute links).
- [x] Same tab or new tab for a `download`-attribute PDF, and which session → DD4 (same tab, same session).
- [x] A setting? → DD1 (none; operator ruling).
- [x] Programmatic downloads → DD5 (structural exemption).
- [x] `blob:`/`data:` PDFs, form posts → DD6 (keep saving; mission ruling).
- [x] A download a page starts without a click → DD11 (blocked, every type, silent; operator ruling 2026-12-17).
- [x] How a will-download tells a form post / framed attachment from an `<a download>` → DD7a (a short-lived marker store; `DownloadItem` exposes neither the request method nor the frame).
- [x] Where "is this a web tab or popup guest" comes from → DD12 (one injected predicate, fail-closed).
- [x] Downloads in a tab opened by a click report no gesture (Leg 1 STOP, 2026-12-17) → DD14 (operator ruling: witness the click).
- [x] Operator navigations report no gesture (Leg 1 rows 21, 22) and the viewer's Save has no discriminator (row 23) → DD15 (initiator split), superseding DD13 and the old rules 3–4.
- [x] A page's own history / reload navigation onto an attachment → DD16 (measured at the start of Leg 2, pre-made ruling).
- [x] Does a rewritten attachment / octet-stream response actually reach the viewer on Electron 45.6.0? What does each case look like at `onHeadersReceived` and `will-download`, and does `hasUserGesture()` tell clicked from unclicked downloads reliably? → **Leg 1 measures them (DD7) BEFORE any product code**; the outcome table and pre-made rulings are in DD7. These are the flight's empirical premises; DD2–DD5 and DD11 are not locked until the table is filled.

### Design Decisions

**DD1 — No setting (operator ruling, 2026-12-16)**
- Server-requested PDFs always open. Saving is the viewer's Save control. Mission criterion 3 retired; the mission records the amendment.
- Trade-off: someone who wants PDFs saved straight to disk clicks Save in the viewer. No settings-store key, no Settings row, no `settings-changed` traffic.

**DD2 — Navigations: rewrite the response headers in the session's one `onHeadersReceived` listener**
- Seam: `session-runtime.js:233`. Installed for every non-internal session by `onSessionCreated` and for the default session at `app-lifecycle.js:393-394`. Today it passes headers through unmodified (`session-runtime.js:258`) after the third-party `Set-Cookie` accounting (`:239-257`).
- Scope rule (all must hold): `details.resourceType === 'mainFrame'`; `details.method === 'GET'`; status 200–299; `isWebGuestWcId(details.webContentsId)` (DD12 — excludes the chrome and overlays on the default session, internal tabs, unknown ids); the response is **PDF-like** (DD2a).
- Rewrite: a `Content-Disposition` whose disposition type is `attachment` (token compared case-insensitively; one value, an array, or a comma-joined value handled) becomes `inline`, keeping its `filename` / `filename*` parameters (quoted, and RFC 5987 `UTF-8''…` forms) so the viewer's Save keeps the server's name; a generic binary `Content-Type` (DD2a) becomes `application/pdf`. Nothing else changes. Header names are matched case-insensitively (the existing `set-cookie` lookup at `session-runtime.js:243` is the pattern).
- The rewrite only ever turns a response INTO `application/pdf` inline — never into any other type; it never removes `X-Content-Type-Options` and never touches cookies. The privacy accounting above it is unchanged (AC in Leg 2: the existing third-party `Set-Cookie` tests stay green and a non-PDF `mainFrame` response's headers stay byte-identical).
- A navigation the page made without a click (a timer, a meta refresh) to an attachment PDF is a NAVIGATION, not a download: it renders, exactly as a self-redirect to an inline PDF does today. DD11 does not apply to it (nothing is saved and `onHeadersReceived` cannot see a gesture).
- Security assessment: the widened behavior is "a top-level GET PDF the server wanted downloaded renders in the already-enabled, sandboxed viewer (`plugins: true`, Mission 14 DD5)". A page could already make any PDF render by linking an inline one; a mislabelled non-PDF forced to `application/pdf` reaches only PDFium, which fails to parse it — never rendered as HTML. No new scheme, no new IPC, no nav-guard change.
- Accepted limits: an attachment PDF inside a frame (`subFrame`) is not rewritten (Chrome does the same) — it saves if clicked, is blocked if not (DD11); a non-GET response is not rewritten (DD6).
- **DD2a — "PDF-like"** is ONE pure predicate shared with DD3: `Content-Type` (or the item's MIME type) is `application/pdf` (parameters ignored, case-insensitive); OR it is `application/octet-stream`, `binary/octet-stream`, `application/x-download`, `application/force-download` or empty, AND the file name ends `.pdf` (case-insensitive) — the name from `Content-Disposition` `filename*` then `filename`, else the last path segment of the URL.

**DD3 — `download`-attribute links: divert at `will-download`, then re-load the address in the same tab**
- A `download`-attribute link never navigates, so no header rewrite reaches it; it arrives only at `will-download` (`register-download-ipc.js:281`).
- ONE pure decision, `decideDownload(facts)` → `save` / `block` / `divert`, with a reason. The registrar reads the facts and acts; the function is unit-tested row by row (Leg 2 matrix). Evaluation order (first match wins):
  1. A pending media record matched (`register-download-ipc.js:292-298`, keyed `chain[0]`) → `save` (DD5).
  2. `downloadingContents` absent, or not `isWebGuestWcId` → `save` (DD5, DD12).
  *(Rules 3–5 revised in flight, 2026-12-17, from Leg 1's table — see DD15. Superseded text: rule 3 "the viewer's own Save, by the measured discriminator only"; rule 4 "an operator navigation recorded at its `loadURL` site (DD13)"; rule 5 "`hasUserGesture() === false` AND no DD14 mark → block".)*
  3. *(retired — the viewer's Save has no discriminator of its own, Leg 1 row 23; it is a browser-initiated download on a tab already showing the PDF and passes rule 5c, then saves at rule 9.)*
  4. *(retired — DD13 superseded by DD15.)*
  5. `hasUserGesture() === false` (DD11, DD14, DD15):
     - 5a. `getInitiatorOrigin()` is non-empty (a PAGE started it without a click) → `block`.
     - 5b. `getInitiatorOrigin()` is empty AND the contents has no committed URL (`''` or `about:blank` — a tab or popup opened a moment ago): read the contents' DD14 **page-open stamp**: stamped unclicked → `block`; stamped clicked → continue; not stamped → continue (a tab the browser or the operator opened — bookmark, MCP `openTab`, an OS-handed link). *(Revised after Leg 2's design review: a URL-keyed, consumable, 60 s record was defeatable by a page opening the same URL twice or a server answering slowly.)*
     - 5c. `getInitiatorOrigin()` is empty AND the contents has a committed URL (a browser-initiated load in an existing tab: address bar, bookmark, MCP `navigate`, reload, the viewer's Save) → continue — UNLESS DD16's measurement builds the operator-navigation mark, in which case 5c continues only with a mark or for the viewer's Save (tab already showing `getURL()` and PDF-like), and blocks otherwise.
     - Unknown gesture (`hasUserGesture` missing or throwing) → `save` at once (never block, never divert).
     - A missing or throwing `getInitiatorOrigin` reads as "unknown" and does not block.
  6. A DD7a marker for `(wcId, getURL())` → `save` (a form post or framed attachment the header pass deliberately left alone).
  7. Requested address `chain[0]` not `http:`/`https:` or failing `isSafeTabUrl` → `save` (DD6: `blob:`/`data:`).
  8. Not PDF-like (DD2a, from `getMimeType()` and `getFilename()`) → `save`.
  9. The tab is already showing `getURL()` (a Save from a PDF already in view) → `save`.
  10. `getInitiatorOrigin()` differs from the tab's committed top-level origin, or is empty/opaque (a cross-origin frame's `download` link) → `save` (Leg 1 confirms what a subframe `<a download>` reports; ruling in DD7).
  11. Loop guard: `(wcId, chain[0])` diverted within the last 30 s → `save`.
  12. Otherwise → `divert`.
- **Facts are read lazily and guarded**: rules 1–2 use only what the handler reads today; every later fact (`hasUserGesture`, `getMimeType`, `getInitiatorOrigin`, `getContentDisposition`, the contents' URL) is read after them, each inside a `try` that yields "unknown" (an unknown gesture is NOT `false` — it does not block; an unknown MIME is not PDF-like), and `event.preventDefault` is called only if it is a function. The existing `will-download` tests build items without these methods and pass `{}` as the event (`register-download-ipc.test.js:443-453` `startDownload`, used around `:464`, `:485`, `:533`, `:547`, `:562`, `:608-640`, `:677`; the direct call at `:942-951`) — they stay green unchanged (Leg 2 AC).
- `block`: `event.preventDefault()`; nothing registered, nothing broadcast, nothing written. `divert`: `event.preventDefault()`, record the loop-guard entry, then — deferred out of the `will-download` stack (`setImmediate`) — load `chain[0]` in the same contents (DD4). `save`: today's path, unchanged.

**DD4 — Same tab, same session**
- A diverted PDF loads in the tab (or popup) whose page started it, via `loadURL(chain[0], { httpReferrer: <the page's current address> })` on that guest's own `webContents`. Never a new tab.
- Rationale: the operator's ruling is "open in the jar it was clicked from". The existing new-tab path gives a **burner** opener a FRESH burner (`src/shared/inherit-container.js:80`) — the PDF would lose the burner's login. The same contents keeps the exact session in every case (persistent jar, burner, popup), needs no new IPC channel and no chrome change (`renderer.js` is at its line budget, 1448, zero headroom).
- What `tab-navigate` does that this skips (`register-tab-ipc.js:1246-1265`) and why it does not matter: `restoreRecordedCredentials` (a page-chosen address is not a Retry); `entry.lastRequestedUrl` (set anyway from `did-fail-load`, `guest-wiring.js:692`); `chromeNavPending` (the chrome did not ask). History, `did-navigate` pushes, load-failure handling and the security chip are driven by guest events and run as for any navigation. The referrer is trimmed to the origin by the existing `onBeforeSendHeaders` (`session-runtime.js:225`), as today.
- Main-side `loadURL` fires no `will-navigate`, so DD3 rule 6's `isSafeTabUrl` is the gate (the two-point boundary's main half, honoured explicitly as `tab-navigate` does at `register-tab-ipc.js:1246`); a source-scan pin ties the `loadURL` to that check.
- Trade-off: the page the link was on is replaced; Back returns to it. Only a clicked link can do this (DD3 rule 5).

**DD5 — Downloads the app starts itself are exempt by where they come from**
- Media panel: `download-media` calls `downloader.downloadURL(url)` and leaves a pending record keyed by tab + address (`register-download-ipc.js:131`, consumed at `:292-298`) → DD3 rule 1. The page context menu's "Save image" (`page-context-model.js:130`) and `overlay-dispatch.js:198` use the same `downloadMedia` path. No other `downloadURL(` exists in `src/` besides `register-download-ipc.js:374` and `main.js:2293`.
- The internal session has no download handler at all (`onSessionCreated` returns at `session-runtime.js:273-285`, before `wireDownloadHandler` at `:309`) — unchanged.
- Retry: `ses.downloadURL(plan.url)` on the jar's session (`register-download-ipc.js:374`). Update installer: `session.defaultSession.downloadURL` (`main.js:2293`). Expected to report no web-guest contents → DD3 rule 2. Leg 1 confirms; if either reports a web guest, the fallback is an explicit "programmatic" marker set at that call site and checked as rule 1 (pre-made ruling, DD7).
- These exemptions come BEFORE the gesture rule, so an app-started download (which carries no page gesture) is never blocked. The URL-keyed rules (9's "already showing", 11's loop guard) come AFTER it and are divert-avoidance guards, not exemptions.

**DD6 — Form posts, `blob:`/`data:`, non-PDFs keep saving (mission rulings) — when clicked**
- DD2 rewrites GET only; a clicked form-posted attachment PDF reaches `will-download` as a navigation download and saves (DD3 rule 6 via the DD7a marker — a re-fetch as GET would lose the body).
- `blob:`/`data:` addresses save (rule 7). Anything not PDF-like saves (rule 8). All of these are subject to DD11 first: without a click they are blocked.

**DD7 — Leg 1 is a measurement leg with pre-made rulings (Mission 14 DD5 pattern; Mission 25 F2 "existence check")**
- Measured on Electron 45.6.0, dev launch, temporary instrumentation only (removed and verified by `git diff` before the leg lands), fixture endpoints from DD8. Cases: inline PDF; attachment PDF (clicked link); octet-stream `.pdf`; same-origin `<a download>` PDF (clicked); the same link triggered by script with no click; an `<a download>` inside a same-origin frame and inside a cross-origin frame; form-POST attachment PDF (clicked submit); frame-embedded attachment PDF; a redirect (302) to an attachment PDF inside a frame; non-PDF attachment (clicked); a clicked link that 302s to an attachment; a clicked `target=_blank` link to an attachment, and a clicked button whose handler calls `window.open` on one; a click followed by more than 6 s of async work and then a script `a.click()` on a `blob:` download (activation expiry); a script `window.open` with no click; meta-refresh to a non-PDF attachment (no click); a typed address-bar address that answers with an attachment; the same through a bookmark and through MCP `navigate`; the viewer's own Save; media-panel download of a PDF; Retry of a PDF download; the update-installer path (or a stand-in `defaultSession.downloadURL`).
- Recorded per case — at `onHeadersReceived`: `resourceType`, `method`, `url`, `webContentsId` kind; at `will-download`: `downloadingContents` kind and id, `getURL()`, `getURLChain()`, `getMimeType()`, `getFilename()`, `getContentDisposition()`, `getInitiatorOrigin()`, `hasUserGesture()`. Instrument `getInitiatorOrigin()` and note that `DownloadItem` has no frame accessor. Then, with a throwaway local patch, confirm (a) a rewritten attachment / octet-stream navigation renders in the viewer with no `will-download`, and (b) a cancelled `<a download>` item followed by a deferred `loadURL` on the same contents renders in the viewer.
- **The viewer's Save needs one real click** (the viewer is an out-of-process frame; MCP `click` cannot reach it — CLAUDE.md, *Standing unobservable-surfaces list*): the Developer asks the operator to click Save once in a prepared tab and reads the instrumentation.
- Pre-made rulings:
  - **Rewrite does not reach the viewer** (blank, or still downloads) → STOP; escalate to the Flight Director; re-plan.
  - **Cancel + deferred same-tab `loadURL` does not render** → STOP; escalate.
  - **Any CLICKED in-page case reports `hasUserGesture() === false`** (a clicked link through a redirect, a clicked `target=_blank` / `window.open`, a clicked form submit, the viewer's Save) → STOP; escalate. Blocking would silently eat downloads the operator asked for; DD11 is not built on an unreliable fact. (The viewer's Save alone may instead be exempted by rule 3 if its discriminator is solid — record which.) Exception: the click-then->6 s-async case is EXPECTED to report `false` (activation expired) — record it; it is DD11's accepted residual.
  - **An operator navigation (address bar, bookmark, MCP `navigate`) reports `hasUserGesture() === false`** → build DD13. **Reports `true`** → DD13 is not built; record why.
  - **A script `window.open` with no click reaches `will-download` with a gesture** → record it as an accepted gap in DD11 (the new tab is created through `open-tab`, which is page-initiated and must never be marked as an operator navigation).
  - **Any NO-CLICK case reports `hasUserGesture() === true`** → record it; DD11 then does not cover that case (an accepted gap, written into the flight log and the mission's Known Issues), no STOP.
  - **Viewer Save arrives with a distinguishing fact** (e.g. a `chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai` initiator, or its request at `onHeadersReceived` has a distinct `resourceType`) → rule 3 uses it AND keeps "the tab is already showing `getURL()`" as an independent second guard. **No distinguishing fact** → "already showing" alone.
  - **The viewer's Save request reaches `onHeadersReceived` as a GET `mainFrame` on a web guest** → record it; DD2's rewrite of it is expected to be harmless (the item still reaches `will-download`); Leg 2 confirms the saved file.
  - **A subframe `<a download>` reports the TOP tab as `downloadingContents`** → rule 8 (initiator vs the tab's committed origin) decides: a cross-origin frame saves; a same-origin frame diverts and replaces the top page (accepted, recorded).
  - **Retry or the installer reports a web guest as `downloadingContents`** → DD5's fallback marker at the call site.
- Output: a decision table in the flight log (one row per case, every recorded fact, the DD3 verdict it implies) that Leg 2 implements verbatim.

**DD7a — The marker store (baseline, not optional)**
- `DownloadItem` exposes no request method and no frame (`node_modules/electron/electron.d.ts`, class `DownloadItem`), so a clicked form-post or framed attachment PDF looks like an `<a download>` at `will-download`. The header pass therefore marks every PDF-like response it deliberately does NOT rewrite (non-GET, or `subFrame`, on a web guest), and DD3 rule 5 consumes the mark.
- A small Electron-free module (`src/main/pdf-download-markers.js`, CJS), constructed once in `main.js` and injected into `createSessionRuntime` and `registerDownloadIpc`. Absent store → no marks written, and DD3 treats a PDF-like item with no store as `save` (fail-closed: never divert what might be a POST).
- Key: `(webContentsId, final-hop URL)` — `details.url` at `onHeadersReceived`, `item.getURL()` at `will-download` (both name the LAST hop; `chain[0]` would miss a redirected framed attachment — Leg 2 pins a redirect row). The pending-media lookup and the loop guard keep keying on `chain[0]` as today.
- Only Leg 1's table can show the store unnecessary (a measured fact that separates the cases); then it is dropped and the flight log says why.

**DD7b — Freshness of the in-memory state this flight adds or reads**

| State | Source of truth | Rebuild | Max staleness | Invalidation |
|---|---|---|---|---|
| Marker store (DD7a) | None — derived from response headers as they pass | None (in memory; empty at launch) | 30 s | Consumed on read; age checked at read; entries over 30 s pruned on every add. A closed tab's entries are not cleaned per tab — the age bound covers them (the `pendingDownloads` pattern, `register-download-ipc.js:44-56`). |
| Loop guard (DD3 rule 11) | None — written at each divert | None | 30 s | Age checked at read; pruned on add. |
| Page-open FIFO (DD14, tabs only) | None — pushed at every `open-tab` branch of `setWindowOpenHandler` with `clicked` from the opener's last activation input | None | 30 s | One entry shifted per `scriptOpened` `tab-create` of that URL; age checked at shift; pruned on push. |
| Page-open stamp (DD14) | The tab's `tabViews` entry / the popup's registry entry | Written once at creation | Lifetime of the contents | Read only while the contents has no committed URL. |
| Last activation input per guest (DD14) | `input-event` on the guest | None | n/a (a timestamp, compared to `ACTIVATION_WINDOW_MS` at read) | Dropped when the guest is destroyed. |
| Pending media records | Existing, unchanged (`register-download-ipc.js:44-56`) | — | 60 s | Existing. |

- Accepted effects: a clicked `<a download>` of an address whose form-post or framed response was marked in the last 30 s, in the same tab, saves instead of opening; a second click on the same `download` link within 30 s, after the first diverted, saves.

**DD8 — Fixture endpoints (permanent, land in Leg 1)**
- Extend `tests/behavior/fixtures/web-compat/serve.mjs` (endpoint doc-comment at the top updated): `/doc-octet.pdf` (same bytes as `/doc.pdf`, `Content-Type: application/octet-stream`, `Content-Disposition: attachment; filename="doc-octet.pdf"`); `/doc-cookie.pdf` (the PDF bytes with `attachment` ONLY when the `gf_pdf=1` cookie is present, else `403` text); `/doc-post.pdf` (POST → attachment PDF; GET → `405`); `/file.txt` (`text/plain`, `attachment`); `/pdf-links.html` (sets the `gf_pdf=1` cookie; a same-origin `<a download href="/doc-cookie.pdf">`; a POST `<form action="/doc-post.pdf">`; a `/file.txt` link; `?frame=1` adds `<iframe src="/doc-attachment.pdf">`; `?auto=pdf` / `?auto=txt` script-click the matching `download` link 1 s after load with no user gesture; `?refresh=1` adds a meta refresh to `/file.txt`; `?auto=nav` sets `location.href` to `/doc-attachment.pdf` 1 s after load; `?xframe=<port>` frames a cross-origin page carrying its own `download` link). Every request is logged to the existing JSONL log with method, path and cookie presence.

**DD9 — Verification apparatus: the dev launch + MCP surface, admin tier**
- Act: `openTab`, `navigate`, `click` (`sendInputEvent` into the top document — a real input, so it carries user activation; the fixture's links and form are in the top document), `evaluate` (form submit, script-triggered events — `executeJavaScript` without a gesture), admin chrome `evaluate` for the media-panel download (`await window.goldfinch.downloadMedia({ webContentsId, url })` — a contextBridge method, `chrome-preload.js:36`, payload fields per `register-download-ipc.js:100-123`; not the renderer evaluate seam, so `SEAM_COUNT` is unchanged). Observe: `captureScreenshot` / `readDom` / `readAxTree` (viewer surface), `enumerateTabs` (address, jar), `downloadsList` (admin-only, `mcp-tools.js:628-631`), the downloads directory listing (isolated per the spec's preconditions), and the fixture's JSONL request log.
- Launch: `npm run dev:automation` with `GOLDFINCH_AUTOMATION_ADMIN=1` and `GOLDFINCH_AUTOMATION_DEV_MINT=1`, key captured per launch, `connectAutomation()` env-key scripts — the operator's standing preference; never the registered `goldfinch-dev` server.
- Leg 2's live smoke exercises every existing apparatus primitive against the new state (CLAUDE.md planning rule): `enumerateTabs`, `enumerateWindows`, `captureWindow`, `captureScreenshot`, `readDom`, `readAxTree`, `evaluate`, `scroll`, `downloadsList` on a diverted-PDF tab and after a blocked download.
- Not observable by the apparatus: the viewer's Save click (out-of-process frame) and a burner tab (MCP `openTab` takes a `jarId` only, `mcp-tools.js:140-155`). Both are unit-pinned through `decideDownload` and join the Flight 2 HAT list.

**DD9a — Planned `web-compat-pdf` rewrite (applied in place by Leg 2; drafted here so the active spec keeps passing on `main` until the code lands)**
- Title becomes "PDFs Open in the Tab; Unclicked Downloads Are Blocked"; Intent rewritten (the "explicit attachments still download" sentence reverses). Preconditions gain `GOLDFINCH_AUTOMATION_ADMIN=1` + dev-mint and the new fixture endpoints. Observables add the fixture JSONL log (`[mixed-frame]` where used: "fetched in the same session / not fetched again" has no browser surface).
- Steps (existing 1–3 unchanged; 4 reversed; 5a/5b/6 kept and renumbered; Leg 2 may tighten wording, not intent):

| # | Actions | Expected Results |
|---|---------|------------------|
| 1–3 | *(unchanged: inline `/doc.pdf` renders within 3 s with recorded timestamps; no download; viewer scrolls)* | *(unchanged)* |
| 4 | Navigate the tab to `/doc-attachment.pdf`. | Within 3 s the viewer shows the fixture PDF's pages in this tab and its address is `/doc-attachment.pdf`; after a further 2 s no new file in the downloads directory and no new `downloadsList` entry. The `navigate` call succeeds (no `ERR_FAILED (-2)`). |
| 5 | Navigate the tab to `/doc-octet.pdf`. | As step 4, for `/doc-octet.pdf`. |
| 6 | Open `/pdf-links.html` in a new tab (sets the `gf_pdf` cookie). Click the "download" link (`/doc-cookie.pdf`). | Within 3 s the SAME tab shows the viewer with the fixture PDF and its address is `/doc-cookie.pdf`; no new file, no new `downloadsList` entry. `[mixed-frame]` The fixture log shows `/doc-cookie.pdf` requested twice, both with the cookie, and no `403` — fetched in the page's own session. |
| 7 | Go back to `/pdf-links.html`. Click the form's submit button (`POST /doc-post.pdf`). | Within 3 s one new file in the downloads directory and one new `downloadsList` entry; the tab still shows `/pdf-links.html`. `[mixed-frame]` The fixture log shows one `POST /doc-post.pdf` and no `GET /doc-post.pdf`. |
| 8 | Click the `/file.txt` link. | A download completes (new file, new `downloadsList` entry); the tab still shows `/pdf-links.html`. |
| 8a | Click the `target=_blank` `/file.txt` link; then click the `window.open` button. | Each opens a new tab and one download completes for each (two new files, two new `downloadsList` entries) — a click that opens a new tab still counts as the operator's (DD14). |
| 9 | Open `/pdf-links.html?auto=pdf` in a new tab and wait 3 s; then open `/pdf-links.html?auto=txt` and wait 3 s; then open `/pdf-links.html?refresh=1` and wait 3 s; then open `/pdf-links.html?auto=open` and wait 3 s. | No new file and no new `downloadsList` entry after any of the four (for `?auto=open`, the script-opened tab exists but nothing is saved); each tab still shows its `/pdf-links.html…` address (the page was not replaced by a PDF). `[mixed-frame]` With `GOLDFINCH_DOWNLOAD_TRACE=1`, the app log shows a `decision=block` line for each (DD11) — the block is asserted, not inferred from absence. |
| 9a | Open `/pdf-links.html?auto=nav` in a new tab (the page sets `location.href = '/doc-attachment.pdf'` 1 s after load, no click) and wait 3 s. | The tab shows the viewer at `/doc-attachment.pdf`; no new file, no new `downloadsList` entry — a no-click NAVIGATION to a PDF renders, as for inline PDFs (DD2). |
| 10 | Open `/pdf-links.html?frame=1` in a new tab and wait 3 s. | No new file, no new `downloadsList` entry (the framed attachment started without a click is blocked); the tab's address is still `/pdf-links.html?frame=1`. |
| 11 | Through the admin chrome `evaluate`, `await window.goldfinch.downloadMedia({ webContentsId: <step-6 tab>, url: <fixture>/doc-attachment.pdf })`. | A download completes (new file, new `downloadsList` entry); the step-6 tab's address is unchanged — an app-started download of a PDF is neither blocked nor turned into a tab. |
| 12–14 | *(today's 5a, 5b, 6 — the extension-URL guard probes — unchanged, renumbered; 5b still runs last among the PDF-tab steps)* | *(unchanged)* |

- Out of Scope gains: the viewer's Save click and the burner case (Flight 2 HAT, `[by-eye]`); Retry and the update installer (unit-pinned by `decideDownload`, not driven live — Retry needs an interrupted download and the installer builds a github.com address); a visible sign of a blocked download (none by ruling).

**DD10 — Docs and standing tax**
- `README.md`: the PDF line (`README.md:70`) says attachment / download-link PDFs open too, with the limits (form posts, frame-embedded attachments, `blob:`/`data:` keep saving), and a sentence that downloads a page starts without a click are blocked (no notice yet).
- `CLAUDE.md`: a *Downloads* bullet for `decideDownload` (rule order, the exemptions-before-gesture rule, the marker store's key and freshness, the same-tab load and its `isSafeTabUrl` gate, the silent block); the Electron-bump standing tax (App database section) gains "re-run Leg 1's PDF, gesture and initiator premise checks (the page-initiated / browser-initiated split of DD15) and the `web-compat-pdf` behavior spec" — closing Mission 14 F1's open debrief item; Sortie 02's `onHeadersReceived` sentence ("no longer touches cookies — it only counts…") amended to say it also rewrites PDF navigations.
- `docs/dev-testing.md`: nothing unless Leg 1 finds an apparatus fact worth recording.

**DD11 — Downloads a page starts without a click are blocked, every type, silently (operator ruling 2026-12-17)**
- `will-download` with `hasUserGesture() === false`, after the app-started and viewer-Save exemptions (DD3 rules 1–3), is cancelled (`event.preventDefault()`): no file, no downloads entry, no broadcast, no notice. Holding pattern until a visible notice and a per-site allow exist (mission Known Issues).
- Scope: DOWNLOADS only. A page that navigates itself to an attachment PDF without a click shows it (DD2) — a navigation, as for inline PDFs today; nothing is saved.
- Accepted residuals (also in the mission's Known Issues): Chromium's user activation lasts a few seconds after a real click, so one click anywhere on a hostile page lets it start downloads for that long; and a legitimate click followed by a slow export (more than about 5 s of async work before the download starts) is blocked silently.
- **Fail-closed direction**: with `isWebGuestWcId` absent, DD3 rule 2 saves — the block is inert and drive-by saves return. That is the right direction for the rewrite and the divert, and the wrong one for the block, so the production wiring is pinned: a source-scan test (the `markScripted` precedent) that `main.js` passes `isWebGuestWcId` (and the marker store) to BOTH `registerDownloadIpc` and `createSessionRuntime`, neuter-verified.
- **Trace**: `GOLDFINCH_DOWNLOAD_TRACE=1` prints one line per `will-download` decision, `[download] decision=<save|block|divert> reason=<code>` — never the address or file name (`docs/dev-testing.md` gains the variable beside `GOLDFINCH_IPC_TRACE`).
- Why silent: a chrome toast is invisible over a guest (`register-overlay-ipc.js:856-860`); a downloads-indicator entry or an address-bar icon was offered and declined for this flight.
- Shared-mechanism note (CLAUDE.md planning rule): `will-download` is shared by every download path. Features that share it and must be unaffected: the media panel's download, Retry, the update installer's download and its "in progress" matching (`register-update-ipc.js:122`), the downloads page and popup, the downloads indicator. Leg 2's unit tests assert each still saves; step 11 covers the media panel live.
- Earlier premises a global hook could change (CLAUDE.md planning rule): the rewrite (DD2) sits in a listener on every web session's response path — Mission 14 DD5 (viewer subframe carve-out: spec steps 12–14 re-run) and Sortie 02 DD3/DD6 (cookie accounting unchanged: existing unit tests, plus the Leg 2 AC). The block (DD11) changes Mission 14's attachment behavior on purpose (spec step 4 reversed).

**DD12 — "Web tab or popup guest" is one injected predicate**
- `registry.getWindowForGuest` looks in `tabViews` only (`window-registry.js:205-210`), which also holds internal tabs; popups live in `popupRegistry` (`main.js:484`, `isPopupWcId`). Neither registrar has the fact today (`register-download-ipc.js:10-40`; `session-runtime.js`'s deps).
- `isWebGuestWcId(id)` := the `tabViews` entry for `id` exists with `trusted === false`, OR `isPopupWcId(id)`. Built once in `main.js`, injected into `createSessionRuntime` and `registerDownloadIpc`. Absent → `false` (fail-closed: no rewrite, no divert, no block — today's behavior), which also keeps the existing registrar tests that build without it green (`register-download-ipc.test.js:452`, `:951`).

**DD13 — Operator navigations are never blocked — SUPERSEDED in flight by DD15 (2026-12-17).** Original text kept for the record:
- A download the operator asked for by typing an address, opening a bookmark, or through MCP `navigate` is not "a page starting a download". If Leg 1 shows these report `hasUserGesture() === false`, the main-side `loadURL` sites the operator drives — `tab-navigate`'s `loadURL` verb (`register-tab-ipc.js:1220-1265`) and the automation `navigate` op — record `(wcId, address)` in the DD7a store as an operator navigation (same key, age and freshness rules; final-hop match falls back to `chain[0]`), consumed by DD3 rule 4.
- NEVER marked: the `open-tab` path (`guest-wiring.js:299`, `:304` → the chrome's `createTab`) — it is page-initiated (`window.open` / `target=_blank`) and its gesture is the page's own; session restore and closed-tab reopen (no download expected; if one occurs it saves only with a gesture).
- If Leg 1 shows operator navigations report `true`, DD13 is not built and the flight log records the measurement.

**DD14 — A new tab or popup opened by a click carries the click (added in flight, 2026-12-17, operator ruling after Leg 1's STOP)**
- Leg 1 rows 14–16 (flight log): a download that starts in a tab opened by a CLICKED `target=_blank` link or `window.open` button reports `hasUserGesture() === false` on the NEW contents, with an empty committed URL and an empty `getInitiatorOrigin()` — the same facts as a tab a page opened by script with no click. Without this, rule 5 would silently eat real "Download" buttons that open a new tab.
- Witness: a per-guest "last activation input" time, fed by `input-event` on the opener — `mouseDown` (any button) or `rawKeyDown`/`keyDown` without the `isautorepeat` modifier — through the existing tab-guest `input-event` wiring (`guest-wiring.js:592`, `:605`; one more consumer or a shared feed, Leg 2's call; popups wired too if their guest has no listener today). Injected (automation) input COUNTS: Chromium itself treats `sendInputEvent` as activation for in-page downloads (Leg 1 rows 2–4, 12 report `gesture true` for MCP clicks), so the witness matches that. This is NOT the vault's gesture witness (which deliberately ignores injected input) and does not touch it.
- **Stamp the new contents, not a URL** *(revised after Leg 2's design review, 2026-12-17)*:
  - Popup (the `allow` branch, `guest-wiring.js:262-293`): where the popup is registered (`popupRegistry.register(popupWcId, {...})`, `guest-wiring.js:406`), the entry gains `pageOpened: { clicked }` with `clicked` = the opener's last activation input within `ACTIVATION_WINDOW_MS` (5 s).
  - Tab (the deny-and-`open-tab` branches, `guest-wiring.js:299`, `:304`): `setWindowOpenHandler` pushes `{ clicked }` onto a per-URL FIFO in the DD7a store (normalized `href`, 30 s TTL); the chrome's `onOpenTab` path already marks such tabs `scriptOpened: true` (`renderer.js` `onOpenTab` → `createTab(..., { scriptOpened: true })`, `tab-controller.js:379`); that flag is carried in the `tab-create` payload (validated as an exact boolean in `tab-create-validate.js`, ignored on a trusted create), and `tab-create`'s web branch, when it is `true`, shifts one entry from the FIFO for its URL and stamps the new `tabViews` entry (`register-tab-ipc.js:323`) `pageOpened: { clicked }` — **an empty FIFO stamps `{ clicked: false }`** (fail-closed: a page-opened tab is never treated as operator-opened). A create without the flag is not stamped (operator- or browser-opened). The chrome is the trusted `tab-create` caller (`gate.chrome`); a page cannot set the flag.
  - The stamp lives as long as the contents (no TTL to outlast, nothing a second open can consume); rule 5b reads it only while the contents has no committed URL.
- Read: DD3 rule 5b, through an injected `pageOpenStampOf(wcId)` (tab entry or popup entry; absent → `null`). The activation listener lives in `wireGuestContents` beside `setWindowOpenHandler` (`contents.on('input-event', …)`; `wireGuestContents` runs for every tab, `register-tab-ipc.js:358`, and every popup, `guest-wiring.js:405`). Injected (automation) input counts. `createGuestWiring` gains an injectable `now` (default `Date.now`).
- Every `open-tab` sender in `src/main/**` pushes onto the FIFO (three today: `guest-wiring.js:299`, `:304`, and the jars page's `internal-open-tab-in-jar`, `register-browser-ipc.js:802`, which pushes `clicked: true` — the operator's own action); source-scan pinned. That is what makes "empty FIFO → unclicked" safe.
- Accepted residuals: two windows opening the same URL near-simultaneously can swap stamps (the FIFO is shifted in `tab-create` arrival order); a page the operator clicked can script-open a download tab for up to 5 s afterwards (Chromium's own activation semantics, as in DD11); if a page opens the same URL twice within 30 s and the operator's click opened one of them, the FIFO order decides which tab is stamped clicked (both tabs load the same URL from the same page — harmless).
- Verification: DD9a gains step 8a (clicked `target=_blank` `/file.txt`, clicked `window.open` button, and a clicked button opening a POPUP with window features → each saves one file) and step 9 gains `?auto=open` and `?auto=popup` (no click → blocked, including a second `window.open` of the same URL).

**DD15 — Who started a download is read from its initiator (added in flight, 2026-12-17, from Leg 1's table)**
- *(Reworded after Leg 2's design review: the split is "non-empty initiator ⇒ page-started in an existing document; empty initiator ⇒ browser-started OR the first load of a tab/popup a page opened (DD14)".)*
- Leg 1 measured a clean split (flight log, decision table): every download a PAGE started — script click (rows 5, 6, 7b), cross-origin frame (8b), framed attachment (10, 11), meta refresh (19), delayed blob (18) — carries a non-empty `getInitiatorOrigin()`; every download the BROWSER started — address bar (21), MCP `navigate` (22), the viewer's Save (23), Retry (25), a new tab's first load (14–16) — carries an empty one. This is Chromium's own model (browser-initiated requests have no initiator origin), and a page cannot set it.
- Consequences: DD13's marks at the `loadURL` sites are not built (they also missed tabs the operator creates — a bookmark middle-click, MCP `openTab`, an OS-handed link — whose first load is browser-initiated with no committed URL, and `tab-create` cannot tell those from a page's `open-tab`, since `scriptOpened` stays chrome-side, `tab-controller.js:379`). The viewer's Save needs no rule ahead of the block (rule 5c, then rule 9). The page-initiated / browser-initiated split joins the Electron-bump standing tax (DD10).
- Security note: a page cannot make its own download browser-initiated except by opening a tab, which `setWindowOpenHandler` records (DD14). A page's `history.back()` landing on an entry that now answers with an attachment is an untested corner (recorded, not built for).

**DD16 — History and reload navigations by a page (measured at the start of Leg 2, pre-made ruling)**
- Unmeasured in Leg 1: a page calling `history.back()` / `history.go()` / `location.reload()` with no click, landing on an address whose server now answers with an attachment. If such a download reports an EMPTY initiator on a committed tab, it passes rule 5c — a drive-by bypass of the block.
- Leg 2 measures it first (fixture `?auto=back` / `?auto=reload` with a server-side flip; non-PDF and PDF variants).
- Ruling: **non-empty initiator** → 5a already blocks it; nothing built; recorded. **Empty initiator** → build an **operator-navigation mark**: `tab-navigate`'s `loadURL`, `reload`, `reloadIgnoringCache`, `goBack`, `goForward`, `kill-reload` verbs (`register-tab-ipc.js:1235-1290`) and the automation `navigate` / `goBack` / `goForward` / `reload` ops (`automation/nav.js`, through an injected `markOperatorNavigation(wcId)` threaded at BOTH production `createEngine` sites — `main.js:878`, `app-lifecycle.js:448` — grep-pinned like `markScripted`) write a per-wcId mark (DD7a store, 30 s, consumed at that wcId's next `will-download`); rule 5c then continues only with a mark or for the viewer's Save, and blocks otherwise. Either way the result and the decision are recorded in the flight log.

### Prerequisites

- [x] Inline PDF viewing works (Mission 14 F1 L4; `register-tab-ipc.js:269`, `guest-wiring.js:339`).
- [x] `web-compat-pdf` spec and the web-compat fixture exist (`tests/behavior/web-compat-pdf.md`, `serve.mjs:454`).
- [ ] Operator available for ONE click on the viewer's Save button during Leg 1 (DD7).
- [ ] Downloads-dir isolation recipe in place for every live run (scratch `XDG_CONFIG_HOME` + `user-dirs.dirs`, per the spec's preconditions) — live runs otherwise write into the operator's real downloads folder.
- [ ] Behavior-run apparatus probed before the flight lands: a dev launch with admin + dev-mint, `downloadsList` and `captureScreenshot` answering.

### Pre-Flight Checklist

- [x] All open questions resolved (the empirical ones are assigned to Leg 1 with pre-made rulings)
- [x] Design decisions documented
- [ ] Prerequisites verified
- [x] Validation approach defined
- [x] Legs defined

---

## In-Flight

### Technical Approach

A pure, Electron-free main-side module (`src/main/pdf-open-policy.js`, CJS like the other main-only decision modules) holds DD2a's "PDF-like" predicate, DD2's header rewrite (input headers + request facts → new headers or `null`, plus whether to mark) and DD3's `decideDownload` (facts → `save` / `block` / `divert` + reason). A second small module holds the DD7a marker store. `main.js` builds the store and the DD12 predicate once and injects both into `createSessionRuntime` and `registerDownloadIpc`. `session-runtime.js`'s existing `onHeadersReceived` calls the rewrite after its cookie accounting and before its callback; `register-download-ipc.js`'s `will-download` reads the facts, calls `decideDownload`, and acts (save as today / cancel / cancel and deferred same-contents `loadURL`). No new IPC channel, no chrome or renderer change, no settings key, no nav-guard change.

### Checkpoints

- [x] Leg 1 decision table in the flight log; temporary instrumentation removed; fixture endpoints landed
- [x] Pure policy module + marker store + unit matrix green; rewrite, block and diversion wired
- [x] `web-compat-pdf` rewritten (status `active`) and run live, pass — 18/18, run `2026-12-17-14-32-10`
- [x] Docs updated (README, CLAUDE.md incl. the Electron-bump tax)

### Adaptation Criteria

**Divert if**:
- A DD7 STOP ruling fires (rewrite does not reach the viewer; same-tab reload does not render; a clicked case reports no gesture).
- The viewer's Save cannot be exempted by any measured fact AND "already showing" does not hold for it (Save would loop, vanish or be blocked).
- Exempting app-started downloads needs more than DD5's fallback marker.

**Acceptable variations**:
- The marker store dropped, if Leg 1 measures a fact that separates form posts and framed attachments from `<a download>`.
- The exact generic-binary MIME list (DD2a), if Leg 1 sees another common one.
- Loop-guard and marker windows, reason strings, module and function names; the policy module split in two.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses. This list will evolve based on discoveries during implementation.

- [x] `pdf-premise-spike` — DD7 measurements on Electron 45.6.0 with temporary instrumentation (removed before landing), the operator's one Save click, the decision table in the flight log; DD8 fixture endpoints land permanently. No product code.
- [x] `pdf-links-open` — the pure policy module and marker store with the full unit matrix (resource type, method, status, guest kind, MIME, file name incl. `filename*`, redirect, loop guard, already showing, pending media, marker, gesture, initiator origin, absent deps); existing tests listed and kept green unchanged (`session-runtime.test.js:186`, `:332`, `:626-633`; `register-download-ipc.test.js:443-453` and its callers, `:769-772`, `:942-951`; `register-update-ipc.test.js:318`); the `main.js` wiring source-scan pin (DD11); `GOLDFINCH_DOWNLOAD_TRACE` (DD11); DD14 (the page-open record and activation witness) and DD15 (the initiator rules); gates run on the staged tree (`git add` first, then `npm test` / `typecheck` / `lint` / `format:check`); the header rewrite, the block and the diversion wired per Leg 1's table; `web-compat-pdf` rewritten (DD9a); the all-primitives live smoke (DD9); docs (DD10).

No HAT leg (operator ruling: hands-on checks are saved for Flight 2's HAT, which inherits this flight's `[by-eye]` items).

---

## Post-Flight

### Completion Checklist

- [ ] All legs completed
- [ ] Code merged
- [ ] Tests passing (`npm test`, `typecheck`, `lint`, `format:check` on the staged tree)
- [ ] Documentation updated

### Verification

- **Unit**: every row of DD7's decision table is a `decideDownload` test (incl. "unknown gesture does not block"); the rewrite's scope rule is a matrix; DD2a's predicate is a table test; the marker store's key, age check and prune; a source-scan pin that the diversion's `loadURL` target passed `isSafeTabUrl`; the fail-closed defaults (no predicate, no store).
- **Behavior**: `/mission-control:behavior-test web-compat-pdf` (rewritten in Leg 2), run at flight end in a dev launch with admin + dev-mint and the downloads-dir isolation recipe.
- **Carried to the Flight 2 HAT (`[by-eye]`)**: the viewer's Save button saves one file with the server's name and the tab stays on the PDF; a `download`-attribute PDF in a **burner** tab opens in that burner with its login intact.
- Accepted residual (flight review): an operator-navigation mark from a navigation that ends in neither a commit nor a download (fail/abort) stays alive up to its 30 s TTL. The certificate-error Proceed load also marks (added in flight review).
