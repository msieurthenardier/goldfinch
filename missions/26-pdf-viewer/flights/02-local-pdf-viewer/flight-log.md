# Flight Log: Goldfinch as the System PDF Viewer

**Flight**: [Goldfinch as the System PDF Viewer](flight.md)

## Summary

Leg 1 `local-pdf-spike` landed; Leg 2 `local-pdf-open` landed; Leg 3 `local-pdf-chrome` next.

---

## Reconnaissance Report

Source: Flight 1 debrief (`../01-pdf-links-open/flight-debrief.md`), checked against `main` at `03fd150` on 2026-12-17.

| Item | Classification | Evidence | Recommendation |
|------|----------------|----------|----------------|
| Rec 1 — operator-load-site inventory invariant | confirmed-live | No scan exists. Marks are pinned per existing site only (`test/unit/download-policy-wiring-invariant.test.js`). | DD8, Leg 2 |
| Rec 2 — a local PDF meets the download policy | confirmed-live (unmeasured) | `src/main/pdf-open-policy.js:285-299` (rule 5c `viewerSave`), rule 7 | DD9, measured in Leg 1 |
| HAT carry-over — the viewer's Save click | confirmed-live | Out-of-process frame; MCP `click` cannot reach it (CLAUDE.md, unobservable surfaces) | Leg 4 |
| HAT carry-over — a `download`-link PDF in a burner | confirmed-live | MCP `openTab` takes a `jarId` only | Leg 4 |
| HAT carry-over — a clicked cross-site frame download | confirmed-live | Cross-site OOPIF input cannot be delivered | Leg 4 |
| Squawk 0244 (spec wording) / 0245 (test line) | confirmed-live, out of scope | `squawks/0244-…`, `squawks/0245-…` | Not folded in (separate turnaround) |

---

## Leg Progress

### Leg 1 `local-pdf-spike` — landed 2026-12-17

Measured on Electron 45.6.0 (dev launch, scratch profile, scratch downloads folder; the real `~/Downloads` listing hash and `~/.config/mimeapps.list` hash were unchanged). Throwaway instrumentation (one JSONL logger, a throwaway `goldfinch-file` scheme and per-session handler, listeners on every guest, `will-download`, `second-instance`, the Shields listeners and a chrome-preload drag logger) was removed before landing; `git diff --stat -- src test scripts docs CLAUDE.md package.json build` is empty. The permanent output is `tests/behavior/fixtures/local-pdf/` (`make-fixtures.mjs`, `README.md`), verified by running it into `<session-scratch>/fx`. Evidence (JSONL, screenshots) stays in `<session-scratch>`.

#### Decision table

| # | Question | Measured result | Leg 2 design input |
|---|----------|-----------------|--------------------|
| 1 | Does the viewer run on `goldfinch-file://<token>/real.pdf` in a burner web guest? | Yes. Toolbar, thumbnails and all 3 pages render (`captureWindow`, `readAxTree` shows a RootWebArea at the token URL). The viewer loads as `chrome-extension://mhjfbm…` subframes. | DD1 candidate A is viable. No STOP. |
| 2 | Find | `findInPage "TWO"` gives 1 match, `"GOLDFINCH"` 3 matches. Works under every privilege set tried. | none |
| 3 | Scroll | MCP `scroll` dy 1000 moves the indicator 1 to 2 (page 2 shown). | none |
| 4 | Print | Operator: the print dialog opened (cancelled). | none |
| 5 | Page title, favicon, `isWebGuestWcId` | Title is the file name (`real.pdf`; briefly empty during load). No favicon event at all (tab shows the default dot). `isWebGuest: true` at `will-download` (`wcType` `window`). | Title fallback to the file name is free. Favicon: none to suppress. |
| 5b | Console | Clean under `{standard, secure}`. See row 6 for the others. | none |
| 6 | Privilege sets (render / find / scroll) | `{standard,secure,stream,supportFetchAPI}`: full UI, find, scroll. `{standard,secure}`: identical, clean console (24 MB PDF streamed in one GET, no Range request issued). `{standard}`: renders, but console `crypto.randomUUID is not a function` (insecure context). `{secure}` and `{}` (non-standard): the toolbar and thumbnails are missing (console `localStorage … Access is denied`; opaque origin), find still matches. | **Minimal clean set is `{ standard: true, secure: true }`.** `stream` and `supportFetchAPI` are not needed; `corsEnabled` is absent and must stay absent (row 11). |
| 7 | Token host case | A standard scheme lowercases the host: a base64url token 404s at the handler (first attempt). | **Mint lowercase hex** (192 bits = 48 chars, under the 63-char label limit). Never a case-sensitive token. |
| 8 | Handler headers / Range | Viewer issues exactly one GET (Range absent) even for 24 MB; status 200 with `Content-Length`; `Content-Disposition: inline` sent. A reload or history return issues one more GET each. | Range/206 is correct to build but was never exercised by the viewer: unit-test it in Leg 2. |
| 9 | Guards on the token tab: first `loadURL`, `reload()`, `goBack()`/`goForward()` | None of `will-navigate`, `will-frame-navigate`, `will-redirect` fires for main's own `loadURL`, `reload`, `goBack` or `goForward` (only `did-start-navigation` / `did-navigate`). | Main-initiated loads bypass `guardNav`; no carve-out is needed for them. Pin with a test that `guardNav` is unchanged. |
| 10 | `#page=` change | `did-navigate-in-page` with the token URL plus `#page=2`, `isMainFrame` true. | DD3: the address substitution must cover `did-navigate-in-page`. |
| 11 | Viewer subframe navigation to the token address | `did-start-navigation` fires (`isMainFrame:false`) for the token address, after `will-frame-navigate` for the `chrome-extension://mhjfbm…` subframes (admitted by the existing carve-out). **No `will-frame-navigate` fires for the token subframe.** | **No second carve-out is needed.** |
| 12 | An http page navigating to the scheme, handler live in a DIFFERENT burner | Top-frame (`location.href`, clicked link): `will-frame-navigate` `isMainFrame:true`, URL unchanged, no request reaches Shields or the handler: refused at `guardNav`. iframe/object/embed: `will-frame-navigate` fires (subframe, not the viewer id): refused at `guardNav`, no request. `window.open`: returns `null`, no tab opened (chrome `isSafeTabUrl`). `img`: request is issued (Shields sees it) and errors because no handler exists on that session. `fetch` / `XHR`: blocked by CORS ("only supported for protocol schemes…") before the handler. | DD12 probes 1-3 hold as designed; `guardNav` / `isSafeTabUrl` unchanged. |
| 13 | Same, handler live in the SAME session (token unknown to the page) | The same guard refusals for nav / iframe. `img` reaches the handler (200, one GET) and errors as an image. `fetch` still CORS-blocked. | The guard does NOT stop sub-resource loads; only the unguessable token and the per-session handler do. Leg 2 must keep a web page from ever sharing the local-PDF burner with a known token (revoke at `destroyed`; consider revoking when the tab navigates off the token address). |
| 14 | Shields | The burner's `onBeforeRequest` AND `onHeadersReceived` DO see the scheme request. `recordRequest` records it: the privacy panel reads "Active on `<token>`", "Connection: Not secure — HTTP", and lists the viewer extension id as a third-party domain (resources 8). After going to an http page and back, the first-party value was briefly the previous page's. | DD3 must suppress all three for a local-PDF entry: first-party label, the security chip (force `none`), and the third-party figure. |
| 15 | Save on the local PDF (operator click) | A real download, not a file picker. `will-download`: `downloadingContents` the tab (`isWebGuest: true`), `getURL()` = `getURLChain()[0]` = the token address (no redirect), mime `application/pdf`, filename `real.pdf`, `getContentDisposition()` = `inline; filename="real.pdf"`, `getInitiatorOrigin()` = `""`, `hasUserGesture()` = `false`. The handler was hit again (second GET, 200, Range absent). `[download] decision=save reason=not-http` (rule 7, as DD9 traced). File `<session-scratch>/downloads/real.pdf`, 1247 bytes, starts `%PDF-`, md5 identical to the source. The tab stayed on the PDF; downloads list record `partition` set, `url` is the token address, state completed. | DD9 confirmed as traced. DD3's downloads-list decision stands (the record stores the token URL). |
| 16 | Save on the http `/doc.pdf` (comparison) | Same facts with `url` = the http address, `disp` empty, `[download] decision=save reason=already-showing` (rule 9). File saved, hash identical to source. | none |
| 17 | `blob:` case: annotate then Save, local and http | Not a `blob:` download. The annotated Save fired **no `will-download`** in the log (only the two plain saves above) and nothing landed in the isolated downloads folder. The operator saw it "work": the viewer used the File System Access save picker (Electron 45 default features include `PdfUseShowSaveFilePicker`), which wrote two files under the operator's home (`real.pdf` at 20:33, `doc.pdf` at 20:29), **both 0 bytes** (no `/Annot`, no `/Ink`, no `%PDF-`). Same on the token tab and on the http tab. Those two empty files were removed by exact name. | **Known Issue, not caused by the local mechanism**: an annotated Save in the viewer writes an empty file through the file picker on this Electron build, on http PDFs too. Not a `decideDownload` matter (no download event, so no rule meets it). Record in the mission Known Issues; not a Leg 2 blocker. The save picker also bypasses the isolated downloads folder. |
| 18 | Drop witness — candidate (a), today's build | **No drag is possible across applications on this host** as the operator experienced it: no drop completed onto any Goldfinch target, and a Linux Chrome control and Windows Chrome also failed to take the same drag. The logger did show **`dragenter`/`dragover` events carrying `Files` reaching the chrome view** (over the welcome surface and tab row; 112 capture/bubble pairs), with `defaultPrevented: false` and `dropEffect: copy`, and no `drop` ever fired, because nothing in the chrome calls `preventDefault` on `dragover`. No main-side event of any kind was seen for a guest (no `input-event` type, `will-navigate`, `did-start-navigation` or console line from a guest for a drag). | **No main-side witness found** (and none measurable): DD5 ruling = toolbar / tab strip only. The chrome-preload listener in Leg 2 must `preventDefault` on `dragover` for `Files` or the drop never arrives; the Windows HAT confirms the drop itself. |
| 19 | Candidate (b) `navigateOnDragDrop`, (c) spoof checks | Not run: moot under DD5's no-witness ruling (operator ruling relayed by the FD). | none |
| 20 | Candidate (d) chrome-side path (`webUtils.getPathForFile`) | Not exercised: no `drop` event arrived (row 18). The chrome's `dragenter`/`dragover` carried types `Files` only (and `text/plain, text/uri-list, text/html` for the URL drags). | Leg 2/4: verify in the Windows HAT. |
| 21 | Intake (DD11) | `node scripts/dev-launch.mjs <abs>/real.pdf <abs>/naïve-ü.pdf` against the running instance: second launch prints nothing, exit 0. The running instance's `second-instance` argv: `[electron, --ozone-platform=wayland, --allow-file-access-from-files, --secure-schemes=goldfinch, --standard-schemes=goldfinch, --streaming-schemes=goldfinch-media, ".", "<session-scratch>/fx/real.pdf", "<session-scratch>/fx/naïve-ü.pdf"]`. Paths arrive absolute and un-mangled, non-ASCII intact; the dev argv carries `.` and switches that `filterLaunchFiles` must refuse. | Confirms DD4's argument split (drop `.` and every `--` flag). |
| 22 | `xdg-mime` (DD6), scratch `XDG_CONFIG_HOME`/`XDG_DATA_HOME` | No `.desktop` file: query `""`. A `.desktop` that declares `MimeType=application/pdf`, nothing set: query already answers `goldfinch.desktop` (fallback to the only declaring file). After `xdg-mime default goldfinch.desktop application/pdf`: `goldfinch.desktop`, written to `<scratch config>/mimeapps.list` only (`[Default Applications] application/pdf=goldfinch.desktop`). Setting another default flips the answer. `~/.config/mimeapps.list` hash `32fc741d…` before and after. | **The status check `xdg-mime query default` can read "default" before the operator chose it** (fallback). Leg 3 should word the row accordingly or read `mimeapps.list`. |
| 23 | Second local-PDF tab | Per-session handler and token: a token minted on one burner's session is unknown to another burner (no handler on a fresh session; rows 12/13). | none |

#### Ruling outcomes

- **DD1**: renders, find works, Save saves → **build candidate A in Leg 2.** Minimal privilege set `{ standard: true, secure: true }`. Lowercase-hex tokens. **No second subframe carve-out** (row 11). No STOP.
- **DD5**: no main-side witness → **over-page drop is not built; toolbar / tab strip only.** The chrome-preload listener must prevent `dragover` for `Files`; the drop is verified in the Windows HAT.
- **DD9**: Save saves, by rule 7 (`not-http`) for the local PDF and rule 9 (`already-showing`) for http. The `blob:` row is a Known Issue (row 17): the annotated Save does not reach `will-download` at all, so no `decideDownload` change.
- **DD11**: second-instance intake confirmed (row 21).

#### Leg 2 design inputs (summary)
1. Privileges `{standard:true, secure:true}`; no `stream`, `supportFetchAPI`, `corsEnabled`.
2. Lowercase-hex token in the host.
3. Main-initiated loads and history navigation fire no `will-navigate`; `guardNav` stays strict; no new carve-out.
4. The viewer subframe to the token address needs no carve-out.
5. Shields records the token as first party and shows "Not secure — HTTP": suppress per DD3.
6. Title falls back to the file name for free; no favicon to handle.
7. `PdfUseShowSaveFilePicker` is on: annotated Save is a picker write of an empty file (Known Issue); plain Save is a normal download through the tab's session (the handler is hit again).
8. Range/206 never requested by the viewer: unit-test it.
9. A sub-resource (`img`) in the same session reaches the handler; revoke the token when the tab leaves the token address and at `destroyed`.
10. Chrome drag listener must `preventDefault` `dragover` for `Files`.
11. `xdg-mime query default` can be a fallback answer.
12. Dev argv contains `.` and Chromium switches; `filterLaunchFiles` must drop them.

#### Security assessment (DD12)

What each party can reach under DD1-DD5 as measured:
- **A web page (any jar)**: cannot navigate to the scheme (top frame, iframe, object, embed refused at `guardNav`, row 12), cannot open it (`window.open` returns `null`), cannot `fetch`/`XHR` it (CORS, rows 12/13), and has no handler on its session unless it is itself in a local-PDF burner. A same-session page could load it as an image (row 13), which needs the unguessable token (192 bits); no token ever leaves the tab (no Referer from a non-http scheme was observed to carry it; not separately measured). It reaches no file path: nothing page-supplied selects one.
- **A local non-PDF** (`fake.pdf`, `report.txt`): refused at intake (extension) and at serve (the throwaway handler checked `%PDF-` and answered 404 otherwise); the 404 path was exercised once on a wrong-case token. Magic refusal with `fake.pdf` itself is a Leg 2 unit test.
- **A second local-PDF tab**: separate burner, separate session, separate handler and token; it cannot load the first tab's token (rows 12/13, 23).

Probes 1-9:
1. Web page cannot navigate to the scheme: **measured here** (row 12).
2. Cannot fetch/embed/link-open: **measured here** (row 12; embed/object/iframe/img/fetch/XHR/open/click/href).
3. Another burner cannot load the token: **measured here** (rows 12/13) plus a Leg 2 unit test.
4. Non-PDF refused at intake and serve: **unit-testable in Leg 2** (intake) / **behavior step** (serve of a `.pdf`-named text file).
5. Directory, FIFO, nonexistent path: **unit-testable in Leg 2**.
6. Symlink: decided at Leg 2 design; **unit-testable in Leg 2** either way (fixtures `link.pdf`, `dangling.pdf`).
7. Nothing page-supplied chooses a path: **measured here** (no guest-visible or main-visible drop witness; no guest channel added) and **unit-testable**.
8. Token never reaches another guest, a log or the snapshot: **unit-testable in Leg 2** (and the logs here redacted it); **behavior step**.
9. UNC / `file://host/…` refused before any filesystem call: **unit-testable in Leg 2**.

#### Operating notes
- Only pids this leg started were stopped (app, drag source, fixture server). The scratch drag source and Linux/Windows Chrome controls could not complete a cross-application drop on WSLg.
- The leg wrote and removed two 0-byte files in the operator's home (`real.pdf`, `doc.pdf`) produced by the annotated-Save picker; the real downloads folder was untouched.
### Leg 2 `local-pdf-open` — landed 2026-12-17

The main-process half. Nothing under `src/renderer/` or `src/preload/` changed (`git diff --stat -- src/renderer src/preload` is empty); the IPC table gained no row.

#### What was built
- **New modules** (Electron-free, CJS): `src/main/local-pdf-store.js` (handles per window, cap 20; lowercase-hex tokens, 192 bits; `bind`/`resolve` by partition; `revoke`/`forgetWc`), `src/main/local-pdf-handler.js` (open once, `fstat`, `%PDF-`, 200/206/416/404, fd closed on every path incl. cancel; `O_NONBLOCK` so a FIFO cannot hang the open), `src/main/launch-files.js` (`filterLaunchFiles`, `extractLaunchFiles`, `admitLaunchFile`, `displayNameOf`).
- **Wiring**: scheme in `main.js` (`{ standard, secure }`, three entries); intake in `app-lifecycle.js` (cold argv, `second-instance`, `open-file`, one buffer behind `launchReady`, `open-local-pdfs` push through `queueChromeSend`); `tab-create` `localPdf` branch in `tab-create-validate.js` (before the URL check) and `register-tab-ipc.js` (per-call peek, partition-in-use refusal, take with the sender window id, mint/bind/install-or-refuse, one load of the token address); `tab-history-snapshot` returns `null` for a local entry; display helper `chromeAddressFor` / `failureForEntry` / `crashForEntry` / `isSameLocalPdfAddress` in `tab-entry-url.js`, used at `did-navigate`, `did-navigate-in-page`, the load-failure and crash pushes, `buildAdoptPayload(p, wc, entry)` and recovery; `tab-security` forced `none`; revocation at `destroyed` and at a leaving `did-navigate`; privacy suppression in `session-runtime.js` (scheme test on the address, a marked aggregate; no injected dep needed); `dropLocalPdfHandles` at window close.
- **CLAUDE.md**: one bullet under the two-point boundary section (scheme, token, revoke, residual, intake split, display helper, privacy, DD8) and the Electron-bump re-run of the `local-pdf` behavior spec.

#### Tests (`timeout 600 npm test`: 7806 -> 7902 tests, 0 failing, 1 pre-existing skip)
- New files: `local-pdf-store.test.js` (8), `local-pdf-handler.test.js` (13; Leg 1's fixture generator into a temp dir, real fs, a recording fd wrapper, a real FIFO), `launch-files.test.js` (13), `load-site-inventory.test.js` (4), `local-pdf-display.test.js` (5), `local-pdf-persistence.test.js` (8), `local-pdf-wiring-invariant.test.js` (6).
- Additions: `app-lifecycle.test.js` (+8 intake), `tab-create-validate.test.js` (+3), `register-tab-ipc.test.js` (+10, through the real `tab-create` handler and a real gate: array and object as the handle, another window's handle, no sender record, partition in use by a tab and by a popup, trusted + `localPdf`, `restoreHistory` + `localPdf`, handle used twice, handler install failing three ways, `tab-history-snapshot`, `tab-navigate` of a raw path), `guest-wiring.test.js` (+9), `chrome-recovery.test.js` (+1), `move-tab-payload.test.js` (+2), `session-runtime.test.js` (+5). Existing pins retargeted: `display-url.test.js` source-scan pin, `move-tab-synchrony.test.js` nested-thunk mutation.
- **Neuter-verified** (each pin runs on the real source and on a mutation that must flip it, `assertMutated`-guarded): the scheme privileges / entry count / `stream` added; a raw `addressForChrome` / `failureForChrome` back in `guest-wiring.js` and `register-tab-ipc.js`, the helper dropped from `buildAdoptPayload`, the entry dropped from `buildRecoveryAdopts`; the `isProtocolHandled` check removed, `takeHandle` window id changed, the revoke removed, a rogue second `protocol.handle('goldfinch-file'`; `goldfinch-file` named inside `guardNav`; `dropLocalPdfHandles` and `launchFiles` removed from the composition root. DD8: a fake new `loadURL` in an existing file, `navigationHistory.goBack`, a wrapped `navigationHistory\n.restore`, a brand-new file, a `reload`, a removed classified site (reported stale), and a comment-only mention (ignored). The DD8 test pins 16 sites (register-tab-ipc 8, guest-wiring 1, register-overlay-ipc 1, register-download-ipc 1, automation/nav 5) and the exclusion list (chrome view reload, engine and `mcp-tools` names).
- Gates on the staged tree: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass.

#### Live check (AC 13)
Dev launch (`GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`, `--automation-dev`, key from `parseDevMintLine`, `connectAutomation()` env-key scripts; never the registered MCP servers), scratch `HOME` / `XDG_CONFIG_HOME` / `XDG_DATA_HOME` and a scratch `user-dirs.dirs`; no other instance was running; only pids I started were stopped. A temporary chrome-preload hook (a `contextBridge` logger for the pushes plus an `ipcRenderer.emit('adopt-tab', ...)` shim) stood in for Leg 3's controller and was removed (`git checkout -- src/preload/chrome-preload.js`; the preload diff is empty).
1. **Cold launch** `dev-launch.mjs <scratch>/fx/real.pdf`: the chrome received one `open-local-pdfs` push, keys exactly `files`, each file exactly `displayPath` / `fileName` / `handle` (32 lowercase hex); the boot window was `noBootTab`.
2. **Create** through `window.goldfinch.tabCreate({ localPdf: { handle }, partition: 'burner:9001', trusted: false })`: returned a wcId; the viewer rendered (toolbar, thumbnails, 3 pages; `document.contentType` `application/pdf`; `findInPage` 3 matches). A second create with the same handle and a create with the handle in an array both returned `null`. A real second launch with `with space.pdf`, `link.pdf` (symlink), `fake.pdf`, `folder.pdf`, `dangling.pdf`, `report.txt` pushed exactly the first three (directory, dangling link and `.txt` refused at intake); `with space.pdf` and `link.pdf` rendered; `fake.pdf` was admitted at intake and served a 404 (`text/html`, empty body).
3. **`enumerateTabs`** reported the tab with the DISPLAY PATH as `url` (title `real.pdf`, from the file name), not the token address; `location.href` via admin `evaluate` was the token address (accepted and stated).
4. **A page cannot reach the token** (an http fixture in another burner, given the live token in its hash): `fetch` rejected, `img` errored, `window.open` returned `null`, the iframe stayed `about:blank`, a top-frame `location.href = goldfinch-file://...` left the page on its http address; the PDF tab was untouched (still `application/pdf`). Downloads list: 0.
5. **Navigate away, then `goBack`**: the PDF tab went to the http page, then Back landed on the token address with `text/html` and an empty body (the handler's 404), as designed.
6. **Privacy**: `privacy-net` for the tab had `firstParty: ''`, `secure: true`, `total: 0`, `thirdPartyCount: 0`; `tab-security` was `none`; `tab-did-navigate` carried the path and `localPdf: { displayPath }`; the token appeared in no chrome push while the tab was on the PDF.

#### Deviations
- **`dropWindow` at window close lives in `window-factory.js`** (the leg named `app-lifecycle.js`): that module never sees a window close; `createWindowFactory` takes an optional `dropLocalPdfHandles(winId)` and calls it in the existing `onWindowClosed` handler (id passed in, no `win.*` read). Pinned in `local-pdf-wiring-invariant.test.js`.
- **`restoreHistory: null` is accepted beside `localPdf`** (an object is refused): `null` is "no restore" everywhere else in the validator, and the chrome's call shape may well carry it. `url`, `scriptOpened` and any extra key on `localPdf` are refused strictly.
- **`resolve(token, partition)` returns `{ path, fileName }`** (not the bare path), so the handler's name check and `Content-Disposition` come from the store.
- **The handler requires the address's name part to equal the token's file name** (decoded), a stricter reading of "serves only `goldfinch-file://<live token>/<name>`".
- **A `chrome-error:` commit revokes the token but keeps `entry.localPdf`** (the leg said leaving the address clears it): clearing it would have pushed the token address (`lastRequestedUrl`) to the chrome for the failed tab. The flag is cleared at the next real address.
- **Privacy suppression is decided on the address** (`goldfinch-file:` prefix plus a marked aggregate), so no `isLocalPdfWc` dep was needed and a navigation cannot race a tab lookup.

### Leg 3 `local-pdf-chrome` — landed 2026-12-18

The chrome half, plus the two main-side follow-ups. `renderer.js` is unchanged at 1447 lines (the construction call's `onOpenExternalUrls: ...` line became `bridge: window.goldfinch,`; `seam-contract.test.js` green, seam still 41). No IPC table row was added (`onOpenLocalPdfs` is a plain main to chrome `ipcRenderer.on`; `preload-channel-literals` and the ipc-gate invariants stay green). `isSafeTabUrl` and `guardNav` are untouched.

#### What was built
- **Main.** `launch-files.js` `admitLaunchFile` reads the first five bytes after the `isFile` check (`openSync` with `O_NONBLOCK`, `readSync` at 0, `closeSync` in a `finally`; any error refuses). `tab-entry-url.js`: `chromeAddressFor` parses ANY `goldfinch-file:` address (path for a host in `entry.localPdfSeen`, else the fixed string `goldfinch-file:`; unparsable gets the fixed string), `failureForEntry` / `crashForEntry` also guard on the scheme of the record's own address, new `titleForEntry`. `register-tab-ipc.js` writes `localPdfSeen` (token host -> display path) at create. `guest-wiring.js`: the leave check revokes only for a string token; a new restore step AFTER it re-sets `entry.localPdf = { displayPath, fileName }` (no token) when the committed host is in `localPdfSeen`; the `tab-did-navigate` `localPdf` key rides when the entry was local OR `localPdfSeen` is non-empty (so `localPdf: null` still goes out on the way to a web address, and on later commits); `tab-security` is `none` for any `goldfinch-file:` commit; the `tab-title` push goes through `titleForEntry`.
- **Preload / controller.** `onOpenLocalPdfs(cb)` (+ `renderer-globals.d.ts`). `external-urls-controller.js` takes `bridge`, holds both pushes behind the one barrier, validates entries, one `barrier.then` per push, background flags per push, a `null` from `createTab` is counted (never a path).
- **`tab-controller.js`.** `createTab` `localPdf` branch before the URL gate (`url === null`, `trusted === false`, three string fields; fresh `jarsClient.makeBurner()`, container ignored, no `restoreHistory`, `tab-create` with `{ localPdf: { handle }, partition, trusted: false }` and no `url`); a non-number reply closes the strip record through `closeTab` (no `tabClose`, a count logged), only on the `localPdf` path; the tab's own `onTabDidNavigate` listener keeps `tab.localPdf`; the adopt branch reads `payload.localPdf` (plain object, string `displayPath`).
- **Surfaces.** `navigation-controller.js` Enter guard (before `toUrl`, matches the raw or trimmed input against `tab.localPdf.displayPath`); `privacy-controller.js` Connection row `Local file` and an explicit `currentSite()` guard; `tab-context-model.js` `isLocalPdf` (omits `tab:duplicate`), threaded in `tab-context-controller.js` and `audit-hooks.js`.
- **Spec and docs.** `tests/behavior/local-pdf.md` (11 steps), README paragraph, `docs/dev-testing.md` intake recipe, fixtures README unchanged, CLAUDE.md bullet extended (chrome half, the never-displayed rule, the restored flag, the intake magic check).

#### Tests (`timeout 600 npm test`: 7902 -> 7950, 0 failing, 1 pre-existing skip)
- New suite: `local-pdf-chrome-main-invariant.test.js` (9: the source-scan pins, each with a mutation that flips it).
- Extended: `launch-files.test.js` (+3 net: fake and zero-byte/short/leading-space refused; read error and open error refuse with the descriptor closed; a FIFO swapped in after the `isFile` check through an injected `fs` returns without hanging, and the open flags carry `O_NONBLOCK`), `local-pdf-display.test.js` (+3: live, revoked-own, foreign/unknown, unparsable, `failureForEntry`/`crashForEntry`, `titleForEntry`), `guest-wiring.test.js` (+5: the restored flag after Back, a token-less flag revokes nothing, a foreign `goldfinch-file:` commit shows the fixed string and `none`, failure and crash on a revoked address, the 404 title), `external-urls-controller.test.js` (+5: barrier, per-push background flags, mixed pushes, malformed entries, a refused create counted), `tab-controller.test.js` (+9: create shape, container ignored, refusals, other paths unchanged, null reply with neighbour active and no `tabClose`, sole tab, already-closed, closed in flight closes through the ordinary IPC, the flag across navigate/Back/malformed, adopt), `navigation-controller.test.js` (+8: POSIX, space, Windows, reverted edit, edited value, no flag, before `toUrl`, star/suggestions/chip), `privacy-controller.test.js` (+4), `tab-context-model.test.js` (+2), `tab-context-controller.test.js` (+1). Existing tests adapted: `app-lifecycle.test.js` (its fake `fs` for the intake gained the five-byte read), the tab-controller harness bridge (`onTabDidNavigate`), `display-url.test.js` (source-scan pin for the `tab-title` push retargeted to `titleForEntry`), `tab-context-controller.test.js` deep-equal (`isLocalPdf: false`).
- **Neuter-verified** (each mutation applied to the real source, the relevant file run, red; then restored): the Enter guard removed (5 fail), the null-reply branch removed (3), the `onTabDidNavigate` listener short-circuited (1), the adopt read removed (1), the `currentSite` guard removed (1), `Local file` removed (2), `tab:duplicate` guard removed (1), `isLocalPdf` threading removed (1), the intake magic check removed (3), per-push background flag changed (3), the fixed-string fallback removed (2); the source-scan pins in `local-pdf-chrome-main-invariant.test.js` each flip on their mutation (the title helper, the string-token revoke guard, security-none for the scheme, the failure and crash scheme guards, the seen map at create, a raw `addressForChrome`, restore-before-leave order).
- Gates on the staged tree: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` pass; `seam-contract.test.js` pass (renderer.js 1447 lines).

#### Live smoke (AC 11)
Dev launch (`GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`, scratch `HOME` / `XDG_CONFIG_HOME` / `XDG_DATA_HOME` and a scratch `user-dirs.dirs`; key from `parseDevMintLine`, `connectAutomation()` env-key scripts; never the registered MCP servers); no other dev instance was running; intake by `node scripts/dev-launch.mjs <abs path>` with the same env (second-instance, no stand-in hooks, the tree carries no temporary code). Stopped only my pids (app via `appQuit`, the fixture server by pid).

| Primitive | Returned for the local-PDF tab |
|---|---|
| `enumerateTabs` | `url` = the PATH, `title` `real.pdf`, `jarId` `burner-<n>`, `security` `none`, `loadState` `ok`; two opens = two distinct `jarId`s; `with space.pdf` and `naïve-ü.pdf` opened, each on its own burner |
| `enumerateWindows` | `keyboardFocus: null` (chrome focus is unreliable on WSLg); one window, then two after the move |
| `captureScreenshot` / `captureWindow` | images (45 KB / 110 KB); the window capture shows the viewer (toolbar, thumbnails, "GOLDFINCH FIXTURE PDF" page 1 of 3), the strip tab `real.pdf`, the address bar showing the path with the neutral lock glyph |
| `readDom` | `url` = the token address (accepted), a 225-character viewer shell document; `title` empty |
| `readAxTree` | 5 nodes |
| `evaluate` | `location.href` = `goldfinch-file://<48 hex>/real.pdf` (accepted), `document.contentType` `application/pdf` |
| `scroll` | `{ok:true}` |
| `findInPage` | `{activeMatchOrdinal:1, matches:3}` |
| `reload` | `{ok:true}`; still `application/pdf` at the same token address |
| chrome `evaluate` of `#address` value | the path exactly; Enter by `pressKey` on the chrome wcId (after `focus()`+`select()`): no navigation (still PDF, bar unchanged, tab count unchanged); positive control: a changed value + Enter navigated to the http page, so the first Enter really reached the field |
| privacy panel (real `#toggle-privacy` click, chrome `evaluate` of the DOM) | Connection `Local file` with `ps-main ` (no `ok`/`bad`); `[data-shield="pause"]` has `hidden` (the "Active on" row is hidden); Cookies `No site` |
| tab move (`tabTearOff` by chrome `evaluate`) | `{ok:true, windowId:2}`; the new window shows the path, `security` `none`, still `application/pdf`; Enter by `pressKey` there is a no-op; the panel reads `Local file`, pause hidden |
| `goBack` after navigating away | the tab landed on the dead token address: `text/html`, empty body, `document.title` empty; the address bar, census `url` and strip title all show the PATH; the chrome document contains neither token; panel Connection still `Local file`; Enter by `pressKey` left the tab and bar unchanged |
| `downloadsList` | `[]` throughout |

Other steps: a page cannot reach a live token (the probe page in the default jar given the token in its hash: `fetch` rejected, image error, `window.open` null, iframe `about:blank`, a top-frame `location.href = goldfinch-file://...` left it on its http address; the PDF tab stayed `application/pdf`); `fake.pdf`, `report.txt`, `folder.pdf`, `dangling.pdf` in one launch produced no tab (census identical); `getHistory` for `personal` and `work` held no `goldfinch-file:` or `.pdf` entry (only the probe page itself, whose own address carried the token I put in its hash); quit and relaunch with a local PDF and an http control tab open restored the http tab and NOT the PDF. `[by-eye]`/HAT, not driven: the viewer's own Save click, the tab context menu's missing Duplicate and the right-click Move to new window (the sheet is unobservable), the Wayland appearance.

#### AC 8 reads: where `tab.url` is read for a local-PDF tab
- Drag payload (`tab-controller.js` dragstart) and tear-off (`requestTearOff`) send the PATH as `url`. Main re-derives the address from the entry (`buildAdoptPayload` -> `chromeAddressFor`), proved live: the moved tab's census `url` and the new window's address bar showed the path. Harmless.
- `privacyClearStorage({ url: tab.url, ... })` (`clearStorage`): not guarded. Main does `new URL(url).origin`; a POSIX path throws (`Invalid URL`, a `Clear failed` toast) and a Windows `C:\x.pdf` parses as scheme `c:` with origin `null`, which `clearStorageData` has no storage for. Neither acts on anything real; accepted, noted here. The button is still shown (the Cookies card's "No site" state has no hide rule for it).
- `new URL(tab.url…)` appears in `src/renderer` only at `privacy-controller.js` `currentSite()` (now behind the explicit `tab.localPdf` guard); `updateAddressChip` also does `new URL(url)` inside a `try`: a POSIX path is the neutral default (no `data-security`), a Windows path parses with host `''` and renders the pushed `none`; neither claims secure or insecure. Left as is (the leg expected no code change).
- `:~970` writes the path to the address bar, as intended.

#### `pSection` variant
The neutral variant already exists: `pSection(title, tone, main, sub)` renders `ps-main ${tone || ''}`, so the Connection row passes `''` (no class); neither `ok` nor `bad` is applied. No CSS change.

#### Deviations
- **`tab-context-model.js` separator guard (not in the leg).** Omitting `tab:duplicate` alone would leave a dangling separator for a local-PDF sole tab with no other window (no duplicate, no move, empty reopen). The section's separator is now emitted only when the section has an item (`!isLocalPdf || hasMove`); for every non-local caller the condition is true exactly as before, and the existing deep-equals stand. Found by the new sole-tab test.
- **The `tab-did-navigate` push after a local PDF.** Because the key now rides whenever `localPdfSeen` is non-empty, a tab that once showed a local PDF pushes `localPdf: null` on every later commit (Leg 2's "next navigation carries no `localPdf` key" test was updated to say so). The chrome's listener treats a missing key as "leave the flag alone" and `null` as "delete".
- **`titleForEntry` fileName for the restored flag** comes from the decoded last path segment of the committed address (the seen map holds only the display path, per the leg).
- **The audit-hooks synthetic model** got `isLocalPdf: false` explicitly (the leg's threading note); it changes nothing.
- **Live smoke of the "Move to new window" Enter**: the new window's Enter no-op had no positive control of its own (the first window's did); the same code path runs.

#### Non-null replies
The other `createTab` paths never receive `null` from the chrome's own calls (a `null` from `tab-create` is produced only by main's refusals for a `localPdf`, a stale partition or a bad payload that the chrome's own validated calls do not send), so only the `localPdf` path gets the new branch.

---

### Leg 4 `local-pdf-drop` — landed 2026-12-18

Files dropped on the chrome open as local-PDF tabs. `renderer.js` is unchanged (1447 lines, seam still 41). `isSafeTabUrl` and `guardNav` are untouched. No path is logged anywhere new.

#### What was built
- **`src/preload/chrome-file-drop.js`** (pure CJS, required by the chrome preload): `isFileDrag(types)` (`Files` present and neither the tab nor the bookmark MIME), `pathsOf(files, getPathForFile)` (first 20 files capped before any native call, one `try` per file, non-empty strings only), `createFileDropHandlers({ getPathForFile, send })` (`dragover`: `preventDefault` + `dropEffect = 'copy'`; `drop`: `preventDefault`, then one `send({ paths })` only if any path remains; an unreadable `files` list is no files).
- **`chrome-preload.js`**: `webUtils` from `electron`, the two `globalThis.document.addEventListener` calls, ONE literal `ipcRenderer.send('chrome-drop-files', payload)`. No bridge method. (`globalThis.document` because the preload sits in the node-globals lint block.)
- **Main**: `gate.chrome.on('chrome-drop-files')` in `app-lifecycle.js` beside `window-boot-config`, calling the same `admitLaunchFiles` then `pushLaunchFiles(rec, files)` closures. A payload that is not a plain object, or whose `paths` is not an array, is refused before any element is read; the list is sliced to 20 first.
- **Table**: `chrome-drop-files: 'chrome'` (213 -> 214; `EXPECTED_CHANNELS` 214, `EXPECTED_CLASS_COUNTS.chrome` 62 -> 63, CLAUDE.md "214 rows"). `eslint.config.mjs` lists the new preload helper in the commonjs block (no `src/preload/**` wildcard).
- **Docs/spec**: CLAUDE.md local-PDF bullet (preload listeners, the `file:` default-navigation hazard, one channel, intake reuse, page-started-drag residual, "a drop over a page is the page's"), `docs/dev-testing.md` step 6, README paragraph, `tests/behavior/local-pdf.md` step 12 (`[by-eye]`/HAT) and Out of Scope.

#### Tests (`timeout 600 npm test`: 7950 -> 7972, 0 failing, 1 pre-existing skip)
- New suite `chrome-file-drop.test.js` (14): type gate (Files alone, mixed, hostile `types`), dragover cancels + `copy`, non-interference (tab, bookmark, `text/uri-list`/`text/plain`, `Files`+tab, `Files`+bookmark: not prevented, `dropEffect` untouched, nothing sent), no-`dataTransfer` events, drop cancels and sends one `{ paths }`, 25-file cap before native calls, one `getPathForFile` throw among three (other two sent), empty/non-string results, a throwing `files` getter, the literal-send scan (+ table class `chrome`), the exactly-`dragover`/`drop` listener scan, the `contextBridge` no-leak scan, the MIME drift guard against `tab-controller.js` and `bookmark-drag.js`, the registration scan.
- Extended `app-lifecycle.test.js` (+8), all through `makeTestGate`: one real PDF gives one push to the SENDER window (not last-focused) with one handle under its id only; a guest, a sheet, a null frame and a missing frame are refused; ten non-plain payload / non-array `paths` shapes (object, string, number, array, `{length:1}` ...) do nothing and do not throw; arrays/objects/numbers/null among paths are dropped by the REAL filter while the string still opens; empty list, `fake.pdf` (bad magic), `report.txt`, a directory and relative paths give no push, `.PDF` is admitted; 25 paths capped at 20; refusals log a count and no path; the "no duplicated admit" source pin (handler calls `admitLaunchFiles(` and `pushLaunchFiles(rec,`, never `launchFiles.filter/admit`). `ipc-gate-invariant.test.js`: constants only.

#### Neuter-verifications (mutation applied to the real source, the file run, red, then restored)
- bookmark MIME literal changed in the helper: 1 fails (drift guard); `&& !list.includes(BOOKMARK_DND_MIME)` removed: 2 fail; the 20-file `slice` removed: 1 fails.
- `admitLaunchFiles(payload.paths...)` replaced by `launchFiles.admit(...)`: 6 fail (including the no-duplicate pin); `!Array.isArray(payload.paths)` removed: 1 fails.
- In-test mutations (each guarded by `assertMutated`): non-literal send, renamed channel, a bridge method naming the channel, a changed tab MIME, a changed bookmark MIME, admit and push swapped in the handler. Each flips its pin.
- Not neuterable by design: the handler's own `if (!rec) return`. The gate class already refuses every non-chrome sender before the handler runs (the gate tests cover that).

#### Live check (AC 6; dev launch, admin + dev-mint, scratch `HOME`/`XDG_*` and a scratch `user-dirs.dirs`; key from `parseDevMintLine`, `connectAutomation()` env-key scripts; no other dev instance was running; the registered MCP servers were never used; the app was stopped by `appQuit`, no process left, nothing written in the repo)
- **(a)** A chrome `evaluate` dispatched `dragover` + `drop` carrying a script-built `x.pdf` `File` onto `#tabs`: the census stayed at 0 web/PDF tabs after 2.5 s and the chrome stayed on its own `file:` document. Stronger than the AC expected: both events came back `defaultPrevented: true`, so the preload's listeners DO see events dispatched from the main world and the `file:` default is cancelled (the `dropEffect` stayed `none` on that synthetic `DataTransfer`, which the page cannot change; the real drag's effect is HAT). A `text/plain` drag dispatched on `body` was NOT prevented (non-interference). The empty-path refusal is what stopped the open.
- **(b)** Main-world `typeof require`, `typeof process`, `typeof webUtils` all `undefined`; `Object.keys(window.goldfinch)` has no key matching `drop`/`path`/`webUtils` other than the four pre-existing bookmark/tab/vault drop callbacks (`onBookmarkDrop`, `onBookmarkOverflowDrop`, `tabAdoptByDrop`, `onVaultCaptureDropped`). The bridge half is also proven by the unit source scan.
- **(c)** `dragPointer` from the `real.pdf` strip tab to past `with space.pdf`: it did reach native DnD (dragstart ran), but WSLg completes no drop, so the tab was torn off into its own window on dragend (the existing tear-off path) instead of reordering. A reorder therefore cannot be observed here, in line with Leg 1 row 18; reorder is covered by the unchanged `tab-controller` drag suites, which stay green. The new listeners were not involved (a tab drag carries the tab MIME, covered by the unit tests).
- **(d)** After the change, `node scripts/dev-launch.mjs <real.pdf> <with space.pdf>` (second-instance intake) opened both as burner tabs (`jarId` `burner-<n>`, `security` `none`, the path as `url`), `enumerateTabs`, `enumerateWindows` and `captureWindow` (image) all returned normally.
- **HAT (Leg 6), carried from the leg**: a PDF on the tab strip, a non-PDF, a folder, several PDFs at once, a drop on the welcome panel, a drop over a page (opens nothing; the chrome does not navigate), a drop over an open sheet, a page-started drag dragged to the tab strip (also: whether a guest-started drag can reach the chrome of the same window at all is unmeasured), and the real `dropEffect` on Windows.

#### Gates (staged tree)
`npm test` (7972 tests, 0 failed, 1 skipped), `npm run typecheck`, `npm run lint`, `npm run format:check` pass; `seam-contract.test.js` pass.

#### Deviations
- The preload helper's `send` takes only the payload; the literal channel lives in the preload alone (so there is exactly one literal, and the scan pins that one).
- `drop` reads `dt.files` inside a `try` (a throwing getter would otherwise abort the listener); not in the leg text.
- `EXPECTED_CLASS_COUNTS.chrome` had to move 62 -> 63 as well (found by the full run; the leg named only `EXPECTED_CHANNELS`).
- The leg's 6(a) as written expected only the empty-path refusal; live it also showed the listener ran (`defaultPrevented`), recorded above.

### Leg 5 `pdf-default-viewer` — landed 2026-12-18

Settings gained a Default PDF viewer row, and the packages now offer PDF opening without taking the default. `renderer.js` is untouched (seam still 41). Nothing was committed.

#### What was built
- **Module (choice recorded: a NEW module, not an extension of `default-browser.js`)**: `src/main/default-pdf-viewer.js` (`createDefaultPdfViewer({ app, shell, execFile, platform, env, logger })`, Electron-free; `support()` dev/appimage/platform/null; async `getStatus`/`makeDefault`; Windows reuses `WIN_DEFAULT_APPS_URL` imported from `default-browser.js`). `main.js` is the only file naming `child_process` (`const { execFile } = require('node:child_process')`, injected).
- **Channels**: `default-pdf-viewer:get-status` / `:make-default` beside the browser pair, `internal` class, arguments ignored, comment cites DD6 (not reveal-gated). Table 214 -> 216, `EXPECTED_CHANNELS` 216, `EXPECTED_CLASS_COUNTS.internal` 78 -> 80, stale "74 internal" comment fixed, CLAUDE.md "216 rows". `defaultPdfViewer` is a required `registerSettingsIpc` dependency (throws at registration; the browser one is not checked, so this is stricter than the leg's "as defaultBrowser is" — harmless, recorded).
- **Row**: `src/shared/default-pdf-viewer-row-model.js` (pure, exact AC 3 copy), `settings.html` fieldset (`default-pdf-status` / `-failure` / `-make-default`) and module tag, `settings-default-pdf-controller.js` (injected `{ document, bridge, rowModel }`, coalesced refresh, issued counter, visibilitychange refresh; no `window` `focus` listener since the leg names only visibilitychange), flat routes for the model and controller, `eslint.config.mjs` module-list entry, bridge methods in `internal-preload.js` and `renderer-globals.d.ts`, three lines in `settings.js`.
- **Packaging**: `package.json` `build.linux.fileAssociations` and `build.mac.fileAssociations` (`role: Viewer`, `rank: Alternate`) only; `build/installer.nsh` adds the `GoldfinchPDF` ProgID (4 writes), `.pdf\OpenWithProgids` value and `Capabilities\FileAssociations` `.pdf` value, and two deletes inside `${ifNot} ${isUpdated}`.
- **Docs**: README "Make Goldfinch your PDF viewer" (per platform, AppImage note), CLAUDE.md *Default PDF viewer* paragraph and count, `docs/RELEASING.md` NSIS note.

#### Tests (`timeout 600 npm test`: 7972 -> 8005 tests, 0 failing, 1 pre-existing skip)
- New: `default-pdf-viewer.test.js` (13: every platform and reason, ENOENT / non-zero exit / timeout / sync throw as `null` with class-only logs, exact argv and options, trailing newline, other `.desktop`, no argument reaches `execFile`, the `execFile` / child-process source-scan pins, `ms-settings:` single literal), `default-pdf-viewer-row-model.test.js` (6, every branch + the win32 button-label drift guard), `settings-default-pdf-controller.test.js` (7, fake DOM).
- Extended: `default-browser-packaging.test.js` 6 -> 12 (fileAssociations placement and `Alternate`, absence by key, never-write-`.pdf`-default regex tolerant of quoting/trailing `\`, `GoldfinchPDF` drift, shared URL; the structural delete count 3 -> 5), `register-settings-ipc.test.js` (+1, channel list, required dependency), `internal-page-map.test.js`, `ipc-gate-invariant.test.js` counts.

#### Neuter-verifications (mutation applied to the real source/config, the file run, red, then restored)
- A second `execFile(` call in `window-registry.js`: 1 fails. `shell: false` -> `shell: true`: 4 fail. An argument array element from a parameter (`env.X`): 3 fail.
- `build.fileAssociations` added at the top level: 1 fails; under `win`: 1 fails; macOS `rank` -> `Default`: 1 fails.
- `.pdf` default written (`Software\Classes\.pdf` empty value name): 2 fail (the write pin and the scan's own planted-text check); `GoldfinchPDF` -> `GoldfinchPdf` in the Capabilities write: 2 fail; an unguarded `DeleteRegKey` for `GoldfinchPDF`: the structural guard fails.
- `openExternal(WIN_DEFAULT_APPS_URL)` -> a literal in the new module: the openExternal pin fails.

#### Real artifacts (AC 7; output in session scratch through `--config.directories.output`, deleted afterwards; nothing in the repo tree. `dist/` and `test-out.txt` in the repo predate this leg and are gitignored)
- **electron-builder 26.18.1**; DD7's citations re-verified: `platformPackager.js:582-583` concatenates top-level and own-platform entries; `NsisTarget.js:739-740` gates `APP_ASSOCIATE` on a non-empty list (`:756`); `electronMac.js:172` `LSHandlerRank: fileAssociation.rank || "Default"`; `LinuxTargetHelper.js:127,261`.
- **deb** (`npx electron-builder --linux deb --publish never`, extracted with `dpkg-deb -x`, never installed): `goldfinch.desktop` has `MimeType=application/pdf;x-scheme-handler/http;x-scheme-handler/https;`. `Depends` includes `xdg-utils`. The deb ships `usr/share/mime/packages/goldfinch.xml`: a `mime-type type="application/pdf"` with `<glob pattern="*.pdf"/>` and `<icon name="x-office-document" />` and nothing else (no magic, no comment, no sub-class). It adds nothing beyond the `*.pdf` glob the system already has, except the generic icon name.
- **AppImage**: not built; `AppImageTarget.js` reads the same entries and writes the same XML, so an integration tool may create a `.desktop` declaring PDFs. Noted in README; the row copy stays true of the file itself.
- **NSIS (Windows)**: `electron-builder --win nsis --x64` with `--config.win.signAndEditExecutable=false` ran on Linux up to the installer script and then failed with `spawn wine ENOENT` (no wine here; the failure is the later step that runs the uninstaller stub). The generated script is in `builder-debug.yml`: it includes `build/installer.nsh`, and a case-insensitive search for `associat` finds NOTHING, so no `APP_ASSOCIATE`/`registerFileAssociations` section was generated. The compiled installer is a stub and was not inspected for registry contents; the registry writes are checked by the config/regex pins, and the real-Windows half moves to the Windows HAT (Leg 6).

#### Live check (AC 8; dev launch `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation`, scratch `HOME`/`XDG_CONFIG_HOME`/`XDG_DATA_HOME` and a scratch `user-dirs.dirs`; key from `parseDevMintLine`, `connectAutomation()` env-key script; no other instance was running; the registered MCP servers were never used; stopped by a chrome `evaluate` `appQuit`, no process left)
- **(a)** Settings opened through the chrome `createTab('goldfinch://settings', null, { trusted: true })`. Row DOM: legend `Default PDF viewer`, status `Available in installed builds only.`, failure line hidden and empty, button `Make default` present and **disabled**. Bridge read: `defaultPdfViewerGetStatus()` -> `{ supported: false, reason: 'dev', isDefault: null, platform: 'linux' }`.
- **(b)** Default browser row unchanged: `Available in installed builds only.`, failure hidden, button disabled; `defaultBrowserGetStatus()` the same dev shape.
- **Linux branch with the real `execFile`** (a node script calling the module; `XDG_CONFIG_HOME`, `XDG_DATA_HOME` and `XDG_DATA_DIRS` all scratch, `XDG_CURRENT_DESKTOP` and `DE` unset — the run printed both as `null` — so `xdg-mime` used its generic backend; a scratch `goldfinch.desktop` declaring `application/pdf`): before `{ supported: true, isDefault: true }` (the fallback answer, as row 22 measured), `makeDefault` `{ ok: true, status.isDefault: true }`, after `isDefault: true`. Scratch `mimeapps.list` is `[Default Applications]` / `application/pdf=goldfinch.desktop` and is the only file written. `~/.config/mimeapps.list` sha256 `78e7257a…` before the script, after it, and after the dev launch: byte-identical. (Row 22 recorded `32fc741d…` for the same file on an earlier day; it has changed since, outside this leg.) No `xdg-mime` ran with the real environment.

#### Gates (staged tree)
`npm test` (8005 tests, 0 failed, 1 skipped), `npm run typecheck`, `npm run lint`, `npm run format:check` pass.

#### Deviations
- **The `openExternal` pin changed**: `default-browser.test.js` asserted exactly ONE `openExternal(` site; the Windows branch of the new module is a second, both passing the one shared constant. The pin now asserts exactly those two sites, both with `WIN_DEFAULT_APPS_URL` (neuter-verified above). The `ms-settings:` literal is still single (pinned in the new suite).
- The `execFile` pin scans for the whole child-process API by name rather than the leg's `exec(`, `spawn(`, `execSync` list, because `handle.exec(` (sqlite) and `.exec(` (regex) exist in `src/main`; method calls are excluded by a lookbehind.
- The `window` `focus` refresh of the browser row's IIFE was not copied (the leg names visibilitychange only).

### Leg 7 `local-pdf-history-rearm` — landed 2026-12-18

#### What was built
- `local-pdf-store.js`: `suspend`, `rearm(token, wcId)`, `isLive`, `stateOf`, `fileNameOf`, `suspendAllForWc(wcId, exceptToken?)`; `resolve` answers `null` for a suspended token; `revoke`/`forgetWc` still delete. Every new method rejects a non-string token / non-integer `wcId` before comparing. `fileNameOf` is an addition to the leg's list: the address must be rebuilt from the store's file name (the entry keeps only the display path).
- `tab-entry-url.js`: `ownLocalPdfTokenFor` (the leg's helper) and `ownLocalPdfDocumentFor` (token + rebuilt address + exact `wcId` binding via the store; fragment ignored).
- `guest-wiring.js`: the leave check calls `suspend`; `suspendLocalPdfsExceptCurrent(entry)` runs at main-frame `did-navigate` (order leave -> sweep -> restore), `did-navigate-in-page` (main frame; a subframe one is ignored), main-frame `did-fail-load` and `did-stop-loading`; the restore carries `{ displayPath, fileName, token, address }` when the token is live.
- `register-tab-ipc.js` `tab-navigate`: `rearmLocalPdfFor(wc, wcId, owner, offset)` before `goBack` (-1), `goForward` (+1), `reload` and `reloadIgnoringCache` (0), in a `try`. No new channel, no chrome change, no new load site.
- Comments updated (`guest-wiring.js`, `main.js`, `local-pdf-handler.js`); CLAUDE.md's local-PDF "Revocation" paragraph is now "Suspend on leave, re-arm on the chrome's history step, delete at destroy" with the residuals; `tests/behavior/local-pdf.md` gains step 8b.

#### Tests (`timeout 600 npm test`: 8014 tests, 8009 pass, 0 fail, 1 skipped, 4 todo)
- `local-pdf-store.test.js`: suspend/rearm/suspendAllForWc lifecycle (other contents untouched, `forgetWc` deletes a suspended token); refusal of an array/object through the real store.
- `register-tab-ipc.test.js` (real `tab-navigate` handler + real gate): Back, Forward, Reload and hard Reload re-arm BEFORE the call (recorded order `['rearm', verb]`); negatives: non-owning chrome, `loadURL` of the token address, index 0 / last index, a throwing `getEntryAtIndex` (verb still runs), a web address, another tab's token, a different path under the same token, a token bound to this contents but not in `localPdfSeen`.
- `guest-wiring.test.js`: leave -> re-arm -> commit serves again, flag carries token and address, twice over; a page's own step (no re-arm) restores a token-less flag; `did-navigate-in-page`, `did-fail-load`, `did-stop-loading` each suspend a re-armed token that landed elsewhere, and the PDF's own address (reload) keeps it; destroy deletes a suspended record. Existing leave tests also assert the record still exists (suspended).
- `local-pdf-handler.test.js`: suspended token 404s, re-armed serves. `local-pdf-display.test.js`: a re-armed (token-carrying) entry shows the path; `ownLocalPdfDocumentFor` accepts only the exact own address.
- Source-scan pins (`assertMutated`, wrap-insensitive): `local-pdf-chrome-main-invariant.test.js` (leave check calls `suspend` only for a string token; sweep sits between leave check and restore), `local-pdf-wiring-invariant.test.js` (did-navigate suspends; sweep at four sites; `rearm(` only in `register-tab-ipc.js` outside the store; no `rearm` in `automation/`). Each has a mutation that turns it red.

#### Live smoke (dev launch `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`, scratch `HOME`/`XDG_*`/downloads under `<session-scratch>`, automation on 48742, fixture http server on 48741; opened with `dev-launch.mjs <abs path>` as in run `2026-12-18-17-00-44`; `connectAutomation()` env-key scripts; admin chrome `evaluate` clicking `#back`/`#forward`/`#reload`; no registered MCP server; app quit by `appQuit`, fixture stopped by pid, ports confirmed free, no download written outside scratch)
| Step | Observed |
|---|---|
| PDF open | `application/pdf`, bar and census `url` = path, `security` `none` |
| MCP `navigate` to the http fixture | `text/html`; token `img` probe from the page: `error` (suspended) |
| Page-run `history.back()` from the http page | **stays on the http page** (not the empty page: the renderer-initiated step to the scheme is refused by the navigation guard; stricter than the leg assumed). Probe afterwards: `error` |
| MCP `goBack` from the http page | the empty page (`text/html`, body length 0), path in the bar (suspended, no re-arm) |
| Chrome `#reload` on that empty page | `application/pdf` again |
| `navigate` away, chrome `#back` | `application/pdf`, bar and census show the path, `captureWindow`/`captureScreenshot` rendered |
| chrome `#forward`, then `#back` again | http page, then `application/pdf` |
| Other primitives on the new state | `enumerateTabs` (url = path, `security` `none`, one burner jar), `enumerateWindows` (`keyboardFocus` `tab`, `booted`), `captureWindow`, `captureScreenshot`, `evaluate` all answered normally |
| **pushState measurement, no user activation** (`navigator.userActivation.hasBeenActive` false; `pushState` to `#a`, chrome `#back`) | Chromium's back skipped BOTH the pushState entry and the activation-less `page.html` entry and landed on the PDF address, but `getActiveIndex() - 1` was the web entry so nothing was re-armed: the page is the **empty 404** (`text/html`), token suspended (probe `error`). Safe, but a functional miss; chrome `#forward` returned to `page.html#a` |
| **pushState with activation** (MCP `click` first, `hasBeenActive` true, `pushState` to `#b`, chrome `#back`) | landed on `page.html` (same document), probe `error` (still suspended); the next `#back` showed the PDF; `#reload` kept it |

#### Gates (staged tree)
`npm test` (8014 tests, 8009 pass, 0 fail, 1 skipped, 4 todo), `npm run typecheck`, `npm run lint`, `npm run format:check` pass.

#### Deviations
- `fileNameOf` was added to the store (not in the leg's method list) so the rebuilt address can be checked without a path.
- Spec step 8b was written for the behaviour measured live: a page's own `history.back()` is refused rather than landing on the empty page; the empty page is reached by MCP `goBack`.
- No spec run was made for 8b beyond the live smoke above (the leg asks for the smoke only).

#### Residuals
- Between the chrome's Back and the PDF's commit the token is live while the departing page is still the document (needs the 192-bit token, never sent: Referer measured `None`).
- The admin automation tier can click the chrome's Back or send Alt+Left and so re-arm.
- A page's own `history.back()` is refused; automation's `goBack`/`goForward`/`reload` land on the empty page.
- **Measured, then FIXED in the same leg (FD ruling):** when Chromium's Back skipped an activation-less entry (a `pushState` on a page that never had user activation, after a PDF), it landed on the PDF without a re-arm (empty page until Reload). `rearmLocalPdfFor` now scans EVERY entry below (Back) / above (Forward) the active index, each read in its own `try`; the current entry only for Reload. A re-armed token the step does not land on is suspended again by the existing sweep. New tests (`register-tab-ipc.test.js`): `local-PDF re-arm: Back and Forward scan every earlier / later entry (skipped-entry landing); a throwing entry is skipped` (PDF at active-2 re-arms; PDF only ahead of Back re-arms nothing; Forward symmetric; a throwing middle entry is skipped and the scan continues). Re-run of the live row (dev launch, scratch HOME/XDG, ports 48742/48741, stopped by `appQuit` and pid, ports free): pushState without activation, chrome `#back` -> `application/pdf` renders (was the empty page); `#forward` -> `page.html#a`, probe `error`; `#back` -> PDF again.

---

## Decisions

### Planning rulings (operator, 2026-12-17)
- A fresh burner per local file.
- The address bar shows the full path.
- A file dropped over a page: the page wins.
- Linux: Settings runs `xdg-mime` for the operator.
- HAT on Linux and Windows only. There is no Mac, so DD13 decides how the macOS criterion is handled.

---

## Anomalies

- **Leg 2 live check: Back to a revoked token address pushes that address to the chrome.** After navigate-away (flag cleared, token revoked) and Back, `did-navigate` pushes the `goldfinch-file://<revoked token>/...` URL with `tab-security` `insecure`, and the strip tab is titled with it (seen in a capture). The token is dead (the handler 404s it), so nothing is reachable, but the chrome briefly holds a token-shaped address and the tab reads oddly. Not fixed here (the leg accepts the 404 residual and the address design is Leg 3's); **Resolved in Leg 3**: a token is never displayed (`localPdfSeen`, the fixed string for a foreign address), the flag is restored after Back, `tab-security` is `none` for any `goldfinch-file:` commit, and the Connection row reads `Local file`.
- **`fake.pdf` (a `.pdf`-named text file) opens an empty tab** (admitted at intake by extension, refused at serve by the magic): **Resolved in Leg 3**: `admitLaunchFile` now refuses it at intake (first five bytes), the serve-time check stays; behavior spec step 4.

- **Leg 3 live smoke: the 404 document after Back has an empty title**, so the strip falls back to the address (the path). Not a defect; the title replacement (`titleForEntry`) is unit-tested and acts only if Chromium ever titles it with the token address.
- **Leg 3: the address chip for a local PDF is the neutral lock glyph** (a POSIX path is unparseable as a URL, so `updateAddressChip` takes its neutral default). It claims nothing; a purpose-made "local file" chip state is a design call left to a later leg if wanted.

---

## Session Notes

### Flight Director Notes

**Design review, cycle 1 (Architect, Sonnet): approve with changes.** Thirteen issues; the FD spot-checked the three high-severity ones against the code before applying them:
- The NSIS `APP_ASSOCIATE` writes the `.pdf` default (`FileAssociation.nsh:65-67`).
- `normalizeHomePageInput('/docs/a.pdf')` returns `https:///docs/a.pdf`.
- `renderer.js` is 1447 lines.

Operator rulings on four of the review's questions:
- Enter on an unchanged address is a no-op.
- Over-page drop is built only if a main-side witness is found.
- The Windows installer offers Goldfinch for PDFs and never takes over the default.
- The macOS criterion is amended to "built, not hand-verified" (mission.md edited).

Fifth question, the same file opened twice: two tabs, following the per-file ruling.

Applied:
- DD1: handler headers, Range support, the fd stat, Shields, guard measurement and the crypto line.
- DD2: one-line citations of the exclusions.
- DD3: the substitution sites, the security chip, the title, the Enter guard, the fail-closed chrome flows, the downloads list.
- DD4: mint at delivery with a TTL, refuse UNC paths, a `localPdf` field on `tab-create`, a new chrome controller.
- DD5: rewritten.
- DD6: the `execFile` pin.
- DD7: Windows writes through `installer.nsh` only.
- DD8: classification by receiver and function.
- DD9: the trace, plus the `blob:` case.
- DD10.
- DD12: probe 9.
- DD13.
- Leg 2 split: drop is now its own leg (five legs).

Re-review warranted.

**Design review, cycle 2 (Architect, Sonnet): approve with changes; applied by the FD as design calls.** That uses the two-cycle cap; the remaining judgement goes to operator approval.
- DD2: the chrome mints the burner, and main admits a fresh, unused `isBurnerPartition`.
- DD4:
  - an opaque per-window handle is pushed and the token is minted at create, with no TTL during the restore;
  - a `localPdf` branch is added before the URL check, using an injected peek;
  - `external-urls-controller.js` is extended line-neutrally (bridge object in place of an arrow), or an extraction is named;
  - `file:` URLs are percent-decoded.
- DD3:
  - the `localPdf` flag rides every adopt path, with a test per path;
  - the Enter guard goes before `toUrl` and compares by value;
  - duplicate is refused main-side through `tab-history-snapshot` returning `null`.
- DD5: the preload's own isolated-world drop listener, because a `File` passed across `contextBridge` is a clone.
- DD7: `fileAssociations` under `mac`/`linux` only (feasibility confirmed at `platformPackager.js:582-584` and `NsisTarget.js:739-740`), with a test pin.

Rejected: the proposed main-side `tab-navigate` backstop. The FD probe gave `new URL('https:///docs/a.pdf').href === 'https://docs/a.pdf'`, so an empty-host check never fires, and the address is valid http(s) that `isSafeTabUrl` rightly admits.

- 2026-12-17: `/mission-control:agentic-workflow` started. Crew file `.flightops/agent-crews/leg-execution.md` loaded; it is well-formed. Developer and Reviewer run on Sonnet. Flight status ready → in-flight.
- **Leg 1 `local-pdf-spike`: tiered low-risk, so no per-leg design review.**
  - Why: it lands no product code. Its only permanent output is a fixture generator, and every throwaway patch is reverted before landing.
  - The security-relevant decisions it feeds already passed two flight design reviews.
  - Its outputs (the decision table, ruling outcomes and the assessment) are judged again when Leg 2 is designed, and Leg 2 is high-risk.
  - Design notes:
    - There is no Linux file manager on this host, so the leg builds a throwaway scratch Electron drag source using `startDrag`.
    - DD5 candidate (b), `navigateOnDragDrop` with a `will-navigate` witness, gets an explicit check for whether page script can spoof the drop.
    - Operator steps are batched into one block per relaunch.

- **Leg 1 landed** (Developer, Sonnet). The FD verified:
  - the instrumentation is removed: `git diff --stat HEAD -- src test scripts docs CLAUDE.md package.json build` is empty;
  - the only staged files are the fixture generator, its README and the flight artifacts;
  - the two 0-byte files the annotated-Save picker wrote to the operator's home are gone.

  Drags: the operator could not complete any cross-app drag on WSLg, onto Goldfinch, Linux Chrome (FD-launched with a scratch profile, then stopped) or Windows Chrome. DD5 resolves to toolbar / tab strip only. The annotated-Save empty file went into the mission's Known Issues (not caused by this mission).
- **Leg 2 `local-pdf-open`: tiered high-risk.** It touches a security surface (a new scheme and handler, the OS intake of local paths) and shared interfaces with existing consumers (`tab-create` validation, the adopt and recovery payloads, the display pushes, `createTab`). A per-leg design review follows.
- **Leg 2 design review** (Developer, Sonnet): approve with changes.
  - Issues:
    - (high) Privacy was in the wrong layer. The Connection row reads `tab.url` in the chrome (`privacy-controller.js:528-535`).
    - (high) The validator runs at `register-tab-ipc.js:237`, before `requireChrome` at `:291`.
    - (high) Several chrome consumers of `tab.url` were unlisted.
    - (medium) Gaps in the load-site list, the revoke address, the stream and fd lifecycle, and per-platform path rules.
  - FD rulings:
    - The privacy Connection row reads "Local file", with no "Active on" row.
    - Tokens stay partition-keyed, with the residual stated: any navigation away revokes, a popup from a burner gets a fresh burner (`inherit-container.js:18-20`), and a create refuses a partition already in use.
    - `navigationHistory.restore` is in DD8's scan.
  - FD verified that `tab-navigate` `loadURL` already gates on `isSafeTabUrl` (`register-tab-ipc.js:1257`).
  - **Split accepted.** The leg is now Leg 2 `local-pdf-open` (the main half; the seam is the `open-local-pdfs` payload and the `tab-create` `localPdf` contract) and Leg 3 `local-pdf-chrome` (the chrome half; designed after Leg 2 lands, carrying the review's chrome issues 1, 3 and 6). Later legs renumber: drop 4, default viewer 5, HAT 6.
  - The leg file was found reworded on disk between write and edit, so the FD rewrote it whole from the current text, with no content lost.
  - **No second review cycle.** The fixes apply the reviewer's own concrete remedies, and the split moves scope out rather than adding design. Leg 2 → ready.

- **Leg 2 landed** (Developer, Sonnet). The FD verified:
  - all files are staged;
  - `git diff --stat -- src/renderer src/preload` is empty;
  - no scratch process remains;
  - leg status is `landed`.

  Two Leg 2 anomalies are folded into Leg 3:
  - (a) Back to a revoked address displays the token. Ruling: no token is ever displayed; a revoked own-token shows its path.
  - (b) `fake.pdf` opens an empty tab. Ruling: intake checks `%PDF-`, because the mission criterion says "refused at every entry point".
- **Leg 3 `local-pdf-chrome`: tiered high-risk.** It touches shared chrome interfaces with existing consumers (`createTab`, the adopt branch, `tab-did-navigate`, the tab context model, the privacy panel), the security display, and `renderer.js` at its zero-headroom budget. A per-leg design review follows.
- **Leg 3 design review, cycle 1** (Developer, Sonnet): approve with changes.
  - (high) AC 5's "a null reply removes the record as today" is false: `onViewCreated` has no null branch (FD-verified, `tab-controller.js:432-445`). The fix is new code.
  - (high) AC 2 as written can't work. `chromeAddressFor` sees only the entry, and Leg 2 clears `entry.localPdf` on leave. Fixed with an entry-owned `localPdfSeen` map.
  - (medium) Spec observability: the census shows `jarId`, not partition; no automation op moves a tab; the spec needs a way to learn the token; Enter must go through `pressKey`.
  - (medium) Further `tab.url` reads; the privacy panel's neutral class; context-model threading.
  - FD rulings:
    - after Back to a revoked own-token address the flag is RESTORED (the path shows, Enter is a no-op, Duplicate stays hidden), because clearing it would let Enter turn the path into `https://docs/…`;
    - the record lives on the entry;
    - the move step uses a chrome `evaluate` of `tabTearOff`, with the right-click path `[by-eye]`.
  - Substantive change to AC 2 and AC 5, so a cycle-2 review is scoped to those.
- **Leg 3 design review, cycle 2** (Developer, Sonnet, scoped to AC 2 and AC 5): approve with changes. Applied:
  - (high) the failure and crash helpers are gated on `entry.localPdf` and would leak a seen-but-revoked token (FD-verified, `tab-entry-url.js:87-106`);
  - (high) the restore must run after Leg 2's leave check;
  - AC 5 reuses `closeTab`, which already skips `tabClose` for a null `wcId` (FD-verified, `tab-controller.js:896`);
  - (low) the 404 title.

  Two cycles is the limit, and no issue is unresolved. Leg 3 → ready.

- **Leg 3 landed** (Developer, Sonnet). The FD verified:
  - all changes are staged, with nothing unstaged or untracked;
  - no stray `server.pid` and no scratch process remain;
  - `renderer.js` is at 1447 lines;
  - leg status is `landed`.

  The deviations are accepted:
  - a section separator is emitted only when its section has an item;
  - `localPdf: null` is pushed on every later navigation of a tab that has ever shown a local PDF;
  - the restored `fileName` comes from the address.
- **Leg 4 `local-pdf-drop`: tiered high-risk.** It adds an IPC channel (table 213 → 214), a security-sensitive path intake from the chrome, and document-wide drag listeners shared with tab reorder and bookmark drag. Design review follows.
- **Leg 4 design review** (Developer, Sonnet): approve with changes.
  - (high) The registration belongs in `app-lifecycle.js`, not a registrar.
  - (high) The chrome-preload send coverage needs its own scan.
  - (medium) The page-started-drag residual is now stated. It is accepted because the operator performs the drag and the page already has the file.
  - (medium) 6(a) proves the empty-path refusal only.
  - (medium) A `file:` default-navigation hazard exists on the chrome today; the new listener closes it for `Files` drags.

  FD decision: no `isTrusted` check in the preload. There is no second cycle. Leg 4 → ready.

- **Leg 4 landed** (Developer, Sonnet). The FD verified that the tree is all staged, with no leftovers and no stray process, and that the leg status is `landed`.
  - The `EXPECTED_CLASS_COUNTS.chrome` move (62 → 63) is accepted. The leg named only the total.
  - Live check (c): `dragPointer` tore the tab off rather than reordering it, because WSLg completes no drop. Reorder stays covered by the unchanged unit suites.
- **Leg 5 `pdf-default-viewer`: tiered high-risk.** Reasons:
  - It adds the first `child_process` call site in `src/main`.
  - Packaging must not take the `.pdf` default.
  - It adds two IPC rows (214 → 216).
- **FD ruling on Leg 1 row 22:** the Linux status reads `xdg-mime query`, because that is what `xdg-open` itself resolves. The copy states the effect ("PDFs open in Goldfinch."), not a choice. A design review follows.
- **Leg 5 design review** (Developer, Sonnet): approve with changes.
  - (high) Left without a rank, electron-builder gives macOS `LSHandlerRank: "Default"` (FD-verified). **FD ruling: `Alternate`**, offer only.
  - (medium) Fixed the registrar dependency, the module script tag, `xdg-mime` isolation (`XDG_DATA_DIRS`, desktop-environment variables) and the deb mime-XML check.
  - No second cycle. Leg 5 → ready.

- **Leg 5 landed** (Developer, Sonnet). The FD verified it:
  - **Tree and status:** everything is staged, nothing is left behind, and the leg status is `landed`.
  - **The `mimeapps.list` hash difference the Developer flagged:** the operator's `~/.config/mimeapps.list` was last modified on 2026-04-28, before this mission. It contains no `goldfinch` or `pdf` line. This flight never wrote it. Leg 1's recorded value was most likely a different digest.
  - **Deviations accepted:** the `openExternal` pin now allows exactly two sites, both using the shared constant; the `execFile` pin excludes method calls; the row controller refreshes on `visibilitychange` only.
  - **Still open for the HAT:** the NSIS build stopped at `spawn wine ENOENT`, so the real Windows registry writes are checked in Leg 6.
- **All autonomous legs landed.** Next is Phase 2d: one Reviewer over every uncommitted change in Legs 1–5. Leg 6 (`hat-local-pdf`) is interactive and follows the commit.
- **Flight review (Phase 2d)** (Reviewer, Sonnet): **[HANDOFF:confirmed]**, with no blocking issues.
  - **Gates, run by the reviewer on the staged tree:** 8005 tests (8000 pass, 0 fail, 1 skipped, 4 todo), plus typecheck, lint and format:check.
  - **Security probes checked against the code:**
    - token reach;
    - revocation;
    - display cleaning at every push site;
    - fd close on every path;
    - non-PDF refusal at intake and serve;
    - `execFile` taking no caller input;
    - no `.pdf` default write in NSIS;
    - no path or token in any log;
    - no classical public-key crypto.
  - **Non-blocking notes, carried to the HAT and debrief:**
    1. The Referer from a `goldfinch-file` page is unmeasured. Add a one-line check at the HAT.
    2. A `window.open` popup from a local-PDF tab shares the burner session. Theoretical: the token is never exposed. This is a residual of the partition-keyed resolver.
    3. `chrome-drop-files` trusts chrome-supplied paths. Accepted: the files are admitted, magic-checked and capped.
    4. Test redundancy was spot-checked only.
  - No fix cycle was needed. Legs 1–5 → `completed`, committed as one flight commit.
- **Behavior test `local-pdf` (2026-12-18, run `2026-12-18-17-00-44`, live, cold cache)**: partial — 10/12 pass, 0 fail, 2 inconclusive by design. Run log: `tests/behavior/local-pdf/runs/2026-12-18-17-00-44.md`.
  - Steps 7 and 12 are "deferred to HAT": the viewer's Save, no Duplicate in the tab menu, and the real drags are `[by-eye]`. Step 12's synthetic-drop substitute passed.
  - Spec Status went to `active`. Its Out of Scope line about the default handler was corrected from "Flight 3" to this flight's Leg 5 / HAT.
  - Carried into `hat-local-pdf`:
    1. Whether the padlock-like glyph beside the address field on a local-PDF tab reads as neutral. The chip carries no `data-security`.
    2. The Validator's 10 spec-wording amendments, recorded in the run log, to apply after the HAT.
  - The chrome `document.hasFocus()` read false on every Enter-no-op row. Each row's positive control proved the keys landed, so no row was blocked.
- HAT fix 1 — blank star-slot gap on local-PDF tabs. The operator found a wide blank gap between the padlock chip and the path: every local PDF is a burner, and `refreshStar` hides the star on burner tabs, leaving its reserved slot empty. The Flight Director ruled a static file glyph in that slot (a look-and-feel fix, chrome-only, single surface, done inline in the HAT). The glyph is decorative (`aria-hidden`, not focusable, no click/drag/save, no IPC) and follows `tab.localPdf`, the same flag the privacy panel and `navigate()` read, set in `refreshStar`'s every call site. The file-handle idea (drag out, save) is deferred by the operator to later work. The gap on other burner and internal tabs is not changed. Files: `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/chrome/navigation-controller.js`, `test/unit/navigation-controller.test.js`, this log.
- HAT progress (Windows, packaged `Goldfinch-Setup-0.20.3.exe` from manual dispatch run 50349554661, installed over the operator's existing 0.20.3 per-user install, profile kept). Baseline before install: `assoc .pdf` -> "File association not found for extension .pdf"; Default apps `.pdf` -> Microsoft Edge. Step 1 install clean; step 2 pass (`assoc .pdf` unchanged, `HKCR\.pdf\OpenWithProgids` lists `GoldfinchPDF` beside `ChromePDF`/`MSEdgePDF`, `GoldfinchPDF\shell\open\command` -> the per-user `Goldfinch.exe "%1"`, `HKCU\Software\RegisteredApplications\Goldfinch` present, Default apps `.pdf` still Edge, Goldfinch's page lists `.pdf`); step 3 pass (cold "Open with": new tab, full path in the bar); step 4 pass (running instance, one at a time via "Open with" — Windows 11 offers no "Open with" for a multi-selection — plus one command line with three RELATIVE names, which opened: something upstream of `filterLaunchFiles` made them absolute; harmless, recorded); step 5 pass (`fake.pdf`, `report.txt`, the `folder.pdf` folder: nothing opens, no dialog); step 6 pass (Settings row text and button, Default apps opened on Goldfinch's page); step 7 pass on all five checks (no Duplicate, viewer Save to Downloads under the file name, neutral grey padlock, privacy panel "Local file" with no "Active on", Move to new window keeps the path) with one nit -> HAT fix 1; step 8 pass (Referer: `links.pdf` with two URI links to a local logger, `127.0.0.1` and `localhost`; both arrived with `Referer=None`, `Origin=None`, `Sec-Fetch-Site: cross-site`; same tab) with one finding -> leg 7.
- Flight Director Notes, HAT fixes:
  - HAT fix 1 (glyph): classified a look-and-feel FIX (one surface, the chrome's address bar; no main wiring), built inline by a Developer (Sonnet). The operator's "file handle" idea (drag out, save from the glyph) was classified a FEATURE (new IPC, a new way to reach the file) and deferred by the operator to later work. The blank star slot on OTHER burner and internal tabs is unchanged (pre-existing).
  - Leg 7 (Back to a local PDF showed an empty page): the designed outcome (DD3/DD4, revoke on leave). Offered three options (keep / re-arm on the operator's history step / never revoke until destroy); the operator chose option 2. Classified a FEATURE on a security-sensitive lifecycle -> a new leg, tiered high-risk, design review (Developer, Sonnet): approve with changes, all adopted except the `Sec-Fetch-*` serving alternative (unmeasured premises). No second design pass (every change was the reviewer's own fix). Implementation (Developer, Sonnet) landed with a live smoke; its skipped-entry row (Chromium skips activation-less entries, so Back landed on the PDF without a re-arm) led to an FD ruling to widen Back/Forward to scan every earlier/later entry, re-verified live. Code review (Reviewer, Sonnet): `[HANDOFF:confirmed]`; non-blocking notes: flight.md checkbox (ticked) and the sweep pin counting calls rather than sites (accepted: `guest-wiring.test.js` drives each of the four events). Residual noted by the reviewer: a Back cancelled by `beforeunload` leaves the re-armed token live until the sweep next fires (inside the leg's stated residuals; not measured whether `did-stop-loading` fires after such a cancel).
  - Both fixes are committed before the remaining Windows steps so a rebuilt installer carries them; the operator checks the glyph and Back by eye on the rebuilt installer.
- Squawk 0246 (stale build icon): `build/icon.png` (761x761, the old flying goldfinch) is the source for every packaged icon and the window icon, but the 2026-07-02 icon refresh (0c357fc) replaced only `src/renderer/assets/goldfinch_color.png`. Operator ruling 2026-12-18: fix on this branch so the HAT rebuild carries it; `build/icon.png` is now a byte-identical copy (1024x1024). Windows may keep showing the old icon on a pinned shortcut until its icon cache refreshes (`ie4uinit.exe -show`, or unpin and re-pin).
- HAT close-out (Windows, rebuilt installer from manual dispatch run 50416941372 carrying `3c17471`; the icon build 50420367610 carrying `57c70c9` also succeeded):
  - **HAT fix 1 and leg 7, re-verified by the operator:** "file glyph looks good"; "back works" (Back from a linked page returns to the local PDF).
  - **Step 9a, drag-and-drop:** a PDF dropped over the address bar opens; a PDF dropped over the tabs opens a new tab; both pass. A drop on the EMPTY tab strip has no effect: `#tabstrip` is a frameless-window drag region (`-webkit-app-region: drag`) and Windows swallows drops there (accepted, recorded; DD5's "tab strip" means over the tabs). The text-file, folder, several-PDFs, welcome-panel, over-a-web-page and over-a-sheet drops were skipped by the operator, as was the page-started `<input type=file>` drag: they stay unit- and synthetic-drop-pinned (Leg 4, `local-pdf` step 12 substitute), not hand-verified.
  - **Step 9b** (a drag started inside a web page and dropped on the chrome): pass.
  - **Step 10, Flight 1 carry-overs:** all pass. The viewer's Save on a web PDF saves one file and the tab stays; a download-link PDF in a burner tab opens in that tab; a clicked download in a cross-site frame saves.
  - **Step 11, uninstall:** skipped by the operator. The "`.pdf` default unchanged after uninstall" half of the leg's second AC is therefore NOT hand-verified; it rests on the `${ifNot} ${isUpdated}` structure and the no-default-write regex pins in `default-browser-packaging.test.js`. Before and after install were verified (Edge both times; `assoc .pdf` unchanged).
  - **Linux packaged HAT:** skipped by the operator (2026-12-18). The deb is built and its association generated (Leg 5 real artifacts), and the intake, drop and Settings row were verified live on the dev build (behavior run `2026-12-18-17-00-44`, Leg 5 live check), but no step of `hat-local-pdf` was walked on the installed deb. The mission criterion's Linux packaged-build clause is unverified by hand.
  - **Annotated Save on Windows** (mission Known Issue, found in Leg 1 on WSLg): not checked during the HAT. The issue stays open.
  - **`local-pdf` spec:** the Validator's 10 amendments from run `2026-12-18-17-00-44` applied, plus the file glyph (HAT fix 1) in step 1.
  - **Fixture cleanup:** the three local servers started for the HAT (ports 48731-48733) are stopped. The operator may delete `C:\Users\<user>\goldfinch-hat` (the Windows fixture folder).
- Flight Director Notes, close-out: the operator skipped step 11 and the Linux walk. Leg 6 is closed as `completed` with those gaps stated in its ACs, not as a pass; the debrief carries them. Deferred feature for the debrief: the local-PDF glyph as a file handle (drag out, save).
