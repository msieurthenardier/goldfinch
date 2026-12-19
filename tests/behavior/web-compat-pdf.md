# Behavior Test: PDFs Open in the Tab; Unclicked Downloads Are Blocked

**Slug**: `web-compat-pdf`
**Status**: active
**Created**: 2026-07-27
**Last Run**: 2026-12-19-17-47-04 (pass, 18/18, live, on Electron 45.8.2 / Chrome 156.0.8078.159: the 45.6.0 → 45.8.2 bump's re-run, squawk 0252; [run log](web-compat-pdf/runs/2026-12-19-17-47-04.md)). Earlier: 2026-12-17-14-32-10 (pass, 18/18, first run in its Mission 26 form; the Validator's recommended amendments are in that run log); 2026-10-06-13-24-48 (pass, 6/6, pre-Mission 26 form).

## Intent

Verifies that following a link to a PDF opens it in the tab — an inline PDF, a server-marked attachment, a generic-binary `.pdf`, and a `download`-attribute link (which re-loads in the SAME tab, in the page's own jar session) — with no copy landing in the downloads folder; that a form-posted download, an in-page `blob:` download, a non-PDF download and the media panel's download still save when the operator started them; and that a download a page starts WITHOUT a click is blocked silently, every file type, while a page that merely navigates itself to a PDF still shows it. The download handler used to accept every `will-download` unconditionally, so "no file appeared" is a real assertion, not a formality; `GOLDFINCH_DOWNLOAD_TRACE=1` makes the block observable instead of inferred.

## Preconditions

- **Downloads-dir isolation (added 2026-10-06 after the first run).** The app saves to `app.getPath('downloads')`, which is the operator's real `~/Downloads` by default. Run under a scratch `XDG_CONFIG_HOME`, and before launch write `$XDG_CONFIG_HOME/user-dirs.dirs` containing `XDG_DOWNLOAD_DIR="<evidence>/downloads"`. Step 4's `downloadsList` `savePath` verifies the redirect.
- Fixture server running: `node tests/behavior/fixtures/web-compat/serve.mjs --port {P} --log {logpath}` — `/doc.pdf` serves a generated multi-page PDF inline (step 3's scroll depends on it); `/doc-attachment.pdf` serves the same bytes with `Content-Disposition: attachment`; `/doc-octet.pdf`, `/doc-cookie.pdf`, `/doc-post.pdf`, `/file.txt` and `/pdf-links.html` (with its `?auto=…`, `?refresh=1`, `?frame=1` switches) are the Mission 26 endpoints (`tests/behavior/fixtures/web-compat/README.md`).
- App launched via `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 GOLDFINCH_DOWNLOAD_TRACE=1 npm run dev:automation` (key captured from the `AUTOMATION_DEV_MINT` line, driven through `connectAutomation()` env-key scripts, never the registered MCP servers), fresh profile; downloads directory known and empty at start. Admin is needed for `downloadsList` and the chrome `evaluate` of step 11; the trace variable is needed for step 9's `decision=block` assertion. Keep the app's stdout: the trace lines are in it.

## Observables Required

- browser (viewer surface via `readDom`/`captureScreenshot`; downloads UI via `downloadsList` — goldfinch MCP, admin tier)
- filesystem (downloads directory listing — Bash)
- app log (the dev-automation stdout with `GOLDFINCH_DOWNLOAD_TRACE=1`: one `[download] decision=<save|block|divert> reason=<code>` line per download — Bash)
- fixture request log (`--log`: method, path and cookie presence per request — Bash) — used where marked `[mixed-frame]`: "fetched in the same session / not fetched again" has no browser surface

## Steps

| # | Actions | Expected Results |
|---|---------|------------------|
| 1 | Snapshot the downloads directory listing. Record timestamp T0 and open a tab to `http://127.0.0.1:{P}/doc.pdf`. Take a timed capture (`captureScreenshot`/`readDom`) and record its timestamp T1. | T1 − T0 ≤ 3s, with both timestamps recorded in the run log: the capture shows visible page content of the fixture PDF and DOM/AX shows the viewer surface, not a blank or error page. A pass without recorded timestamps is not a pass. |
| 2 | Wait 2s, then list the downloads directory and call `downloadsList`. | No new file in the directory; no new entry in the downloads surface — inline render did not double-trigger a download. |
| 3 | Scroll the viewer. | Viewer responds (page position changes) — it is a live viewer, not a static error frame. |
| 4 | Navigate the tab to `http://127.0.0.1:{P}/doc-attachment.pdf`. | Within 3s the viewer shows the fixture PDF's pages in this tab and its address is `/doc-attachment.pdf`; after a further 2s no new file in the downloads directory and no new `downloadsList` entry. The `navigate` call succeeds (no `ERR_FAILED (-2)`). |
| 5 | Navigate the tab to `http://127.0.0.1:{P}/doc-octet.pdf`. | As step 4, for `/doc-octet.pdf` (generic binary type, `.pdf` name). |
| 6 | Open `http://127.0.0.1:{P}/pdf-links.html` in a new tab (it sets the `gf_pdf` cookie). Click the "download" link (`#dl-cookie`, `/doc-cookie.pdf`). | Within 3s the SAME tab shows the viewer with the fixture PDF and its address is `/doc-cookie.pdf`; no new file, no new `downloadsList` entry; the app log shows `decision=divert reason=pdf-link`. `[mixed-frame]` The fixture log shows `/doc-cookie.pdf` requested twice, both with the cookie, and no `403` — fetched in the page's own session. |
| 7 | Go back to `/pdf-links.html`. Click the form's submit button (`#post-submit`, `POST /doc-post.pdf`). | Within 3s one new file in the downloads directory and one new `downloadsList` entry; the tab still shows `/pdf-links.html`. `[mixed-frame]` The fixture log shows one `POST /doc-post.pdf` and no `GET /doc-post.pdf`. |
| 8 | Click the `/file.txt` link (`#link-txt`). | A download completes (new file, new `downloadsList` entry); the tab still shows `/pdf-links.html`. |
| 8a | Click the `target=_blank` `/file.txt` link (`#link-blank-txt`); then the `window.open` button (`#btn-open-txt`); then the popup button (`#btn-popup-txt`). | Each click saves one file (three new files, three new `downloadsList` entries) — a click that opens a new tab or popup still counts as the operator's (DD14). |
| 9 | Open `/pdf-links.html?auto=pdf` in a new tab and wait 3 s; then open `/pdf-links.html?auto=txt` and wait 3 s; then `?refresh=1` and wait 3 s; then `?auto=open` and wait 3 s; then `?auto=popup` and wait 3 s. | No new file and no new `downloadsList` entry after any of the five (for `?auto=open` and `?auto=popup` the script-opened tab or popup exists but nothing is saved); each page tab still shows its `/pdf-links.html…` address (the page was not replaced by a PDF). `[mixed-frame]` With `GOLDFINCH_DOWNLOAD_TRACE=1` the app log shows a `decision=block` line for each (`no-click-page`, or `no-click-opened-tab` for `?auto=open`) — the block is asserted, not inferred from absence. |
| 9a | Open `/pdf-links.html?auto=nav` in a new tab (the page sets `location.href = '/doc-attachment.pdf'` 1 s after load, no click) and wait 3 s. | The tab shows the viewer at `/doc-attachment.pdf`; no new file, no new `downloadsList` entry — a no-click NAVIGATION to a PDF renders, as for inline PDFs. |
| 10 | Open `/pdf-links.html?frame=1` in a new tab and wait 3 s. | No new file, no new `downloadsList` entry (the framed attachment started without a click is blocked); the tab's address is still `/pdf-links.html?frame=1`; the log shows `decision=block`. |
| 10a | Open `/flip?key=<fresh>&kind=txt&auto=back` in a new tab and wait 6 s; then open `/flip?key=<fresh>&kind=txt&auto=reload` and wait 6 s. | No new file after either: a page's own `history.back()` / `location.reload()` that lands on an attachment is blocked (`decision=block`, `no-click-unmarked-load` for the history case, `no-click-page` for the reload). |
| 10b | In a tab on `/pdf-links.html`, `navigate` (MCP) to `/file.txt`; then type `/file.txt` in the address bar (`#address`) and press Enter. | Each saves one file — the operator's own navigation is never blocked (`decision=save`). |
| 11 | Through the admin chrome `evaluate`, `await window.goldfinch.downloadMedia({ webContentsId: <step-6 tab>, url: <fixture>/doc-attachment.pdf })`. | A download completes (new file, new `downloadsList` entry; trace `decision=save reason=pending-media`); the tab's address is unchanged — an app-started download of a PDF is neither blocked nor turned into a tab. |
| 12 | Call MCP `navigate` on the PDF tab to `chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html`. | The call is refused at the automation `bad-url` gate and the tab does not land on an extension page. *(Proves ONLY the automation URL gate. It does not reach the app's top-frame guard.)* |
| 13 | Type the same URL into the omnibox (`#address`) and submit. **Run last among the PDF-tab steps: it replaces the viewer.** | The omnibox normalizes the input to `https://chrome-extension//…`, which fails (`ERR_NAME_NOT_RESOLVED`); no extension page commits. *(Proves ONLY omnibox normalization. The app's own top-frame guard for `chrome-extension:` is not reachable from steps 12/13; it is unit-pinned in `test/unit/guest-wiring.test.js`, test `PDF-viewer carve-out: top-frame will-navigate and will-redirect to the viewer URL stay refused (guardNav untouched)`, with the matrix of sibling `PDF-viewer carve-out` tests.)* |
| 14 | Open `http://127.0.0.1:{P}/oauth/opener.html` and wait for it to load. `evaluate` a page-JS top-frame navigation attempt: `location.href = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html'`. Wait 3s, then read the tab URL and DOM, and capture refusal evidence: the guest console messages and/or the app main log (dev-automation stdout) for the blocked navigation. | The navigation does not commit: after 3s the tab is still on `/oauth/opener.html` with no extension content in the DOM, and the console or main-log evidence of the refusal is quoted in the run log. If Chromium refuses before any log line is emitted, record that explicitly (absence of evidence after the 3s wait) rather than passing silently. *(The guard's strictness is unit-pinned in `test/unit/guest-wiring.test.js`.)* |

**Ordering note.** Step 13 replaces the PDF tab's content, so it runs last among the PDF-tab steps. Steps 12 and 14 do not disturb the viewer, but run 14 in its own tab. Steps 6-11 each open their own tabs so a blocked or saved download in one cannot be mistaken for another; read the downloads directory and the trace after each step, not once at the end.

**Apparatus notes.**
- `click` does not reach the PDF viewer's out-of-process iframe (OOPIF); `scroll` does. Use `scroll` for step 3.
- `captureWindow` can fail transiently with "chrome window unavailable". Fall back to `captureScreenshot` against the chrome wcId (admin tier, via `getChromeTarget`) and note the fallback in the run log.

## Out of Scope

- PDF viewer feature depth (search, print, annotations) — Chromium built-ins, not goldfinch surface.
- MIME-sniffed extensionless PDFs — follow Chromium defaults; revisit only if real-world breakage appears.
- **The viewer's own Save click** (out-of-process frame; MCP `click` cannot reach it) and a `download`-attribute PDF opened in a **burner** tab (MCP `openTab` takes a `jarId` only): both are `[by-eye]` and carried to Flight 2's HAT; the decision for each is unit-pinned in `test/unit/pdf-open-policy.test.js`.
- Retry and the update installer: unit-pinned (`decideDownload` rule 2); Retry needs an interrupted download and the installer builds a github.com address, so neither is driven live.
- A visible sign of a blocked download: there is none, by operator ruling (a chrome toast is invisible over a guest); the trace line is the only observable.
- A click inside a cross-site frame (cross-site OOPIF input is undeliverable to the apparatus).
