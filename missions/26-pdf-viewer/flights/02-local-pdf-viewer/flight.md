# Flight: Goldfinch as the System PDF Viewer

**Status**: completed
**Mission**: [PDFs Open in Goldfinch](../../mission.md)

## Contributing to Criteria

- [ ] Opening a `.pdf` from the operating system — double-click when Goldfinch is the default, or "Open with Goldfinch" — shows it in a Goldfinch tab, whether or not Goldfinch was already running; verified on a packaged build on Linux (the deb; the AppImage once the operating system has integrated it), Windows and macOS. *(Packaged-build HAT on Linux and Windows. macOS: built, not hand-verified — criterion amended by operator ruling 2026-12-17, DD13.)*
- [ ] Dragging a `.pdf` file onto a Goldfinch window — over the page or over the browser's own toolbar — opens it in a tab, and dragging any other kind of file does not open it. *(HAT. Over the toolbar / tab strip always; over a page only if Leg 1 finds a main-side drop witness — DD5, operator ruling.)*
- [ ] A local PDF opens in a throwaway session: nothing about it reaches a persistent jar's history, cookies or storage, and it is not restored as a local file after the operator closes it.
- [ ] Showing local PDFs gives no web page and no local non-PDF file a way to read local files or reach a tab it could not reach before; the mechanism is a named design decision with a recorded security assessment, and the two-point hostile-URL boundary stays closed to every other local file. Proven by named probes (DD12).
- [ ] Where the operating system allows an application to make itself (or ask to be made) the default PDF viewer, Goldfinch offers that control; where it does not, the operator is told where the operating system's own setting is.
- [ ] *(Carried from Flight 1, `[by-eye]`)*: the viewer's own Save button saves one file and the tab stays on the PDF; a `download`-attribute PDF in a **burner** tab opens in that burner with its login intact; a clicked download inside a cross-site frame behaves per Flight 1's table.

---

## Pre-Flight

### Objective

A `.pdf` file on the operator's machine opens in a Goldfinch tab — from the operating system (file association, "Open with", a second launch) or by dragging it onto a window — each in its own fresh burner session, served through a mechanism that can only ever deliver that one PDF. No web page and no non-PDF local file gains anything. Settings offers "make Goldfinch the default PDF viewer" where the OS lets an app do that, and points to the OS setting where it does not.

### Open Questions

- [x] Burner per file or shared → **fresh burner per file** (operator, 2026-12-17).
- [x] What the address bar shows → **the full path** (operator, 2026-12-17); see DD3 for what that means for automation.
- [x] A PDF dropped over a page with its own drop zone → **the page wins** (operator, 2026-12-17); Goldfinch opens it only when the page does not take the drop, or when it lands on the tab strip / toolbar.
- [x] Linux default-viewer control → **Settings runs the one fixed `xdg-mime` command** (operator, 2026-12-17).
- [x] HAT platforms → **Linux (WSLg) and Windows**; no macOS (operator, 2026-12-17) — DD13.
- [x] Enter on the unedited path → **no-op**; an edited value navigates normally (operator, 2026-12-17) — DD3.
- [x] Over-page drop → **toolbar / tab strip only unless Leg 1 finds a main-side drop witness** (operator, 2026-12-17) — DD5.
- [x] Windows registration → **offer only, never take over the `.pdf` default** (operator, 2026-12-17) — DD7.
- [x] macOS criterion → **amended to "built, not hand-verified"** (operator, 2026-12-17) — DD13.
- [x] The same file opened twice → **two tabs, two burners** (follows the per-file ruling; no "focus the existing tab" lookup, which would need a path index).
- [ ] Does Chromium's PDF viewer run on a non-http, app-served address in a web guest, and do Save, print and find work there? → Leg 1 measures it (DD1, pre-made ruling).
- [ ] Does main see a file drop over a guest page without the page's help? → Leg 1 measures it (DD5, pre-made ruling).

### Design Decisions

**DD1 — The local-PDF mechanism: a dedicated scheme, served per tab from a token, decided by Leg 1's measurement (security decision)**
- **Shape (candidate A, preferred).** A new privileged scheme (working name `goldfinch-file`; final name in Leg 2), registered beside `goldfinch` and `goldfinch-media` in the one `protocol.registerSchemesAsPrivileged` block (`main.js:256`; `standard`/`secure`/`stream` as Leg 1 finds necessary for the viewer). It is handled ONLY on the local-PDF tab's own burner session, by a session-scoped `protocol.handle` installed when main builds that tab (wrapped in a `try`: a second `handle` of the same scheme on one session throws) — the same "handler exists on one session only" shape as the internal scheme (`app-lifecycle.js:421`).
- **What the handler serves.** A 192-bit token bound to one absolute path (the media-proxy token pattern, `media-proxy-tokens.js`). The served address is `<scheme>://<token>/<file name>` — no folder in it. The handler answers exactly that token on exactly that session. It opens the file ONCE, `fstat`s the descriptor and refuses a non-regular file (a path swapped for a FIFO or directory after intake is refused at serve time too), refuses anything whose first bytes are not `%PDF-`, and streams it with `Content-Type: application/pdf`, `Content-Disposition: inline; filename="<name>"`, `Content-Length` and Range/206 support (copy `media-proxy-handler.js`). Custom-protocol responses bypass `onHeadersReceived` (CLAUDE.md, internal pages), so Flight 1's header rewrite does not run and the handler sets every header itself. Anything else: 404.
- **Shields on this session.** `onSessionCreated` installs Shields' `webRequest` listeners on every burner session (`session-runtime.js` `onSessionCreated`/`applyShields`). Leg 1 measures whether those listeners see a request to the scheme (if `recordRequest` records the token as the first party, the privacy panel must not show it — DD3).
- **Navigation guards.** `will-navigate`/`will-frame-navigate` do not fire for main's own `loadURL`/`reload` (Electron docs), so the first load (`register-tab-ipc.js:394`-shaped create) and a reload bypass `guardNav` (`guest-wiring.js:343`) — Leg 1 measures it rather than assumes. `guardNav` stays strict: a PAGE-initiated navigation to the scheme is refused. If the viewer issues its own subframe navigation to the token address, a second carve-out (exact scheme, subframe only, local-PDF guest only) becomes a named decision in Leg 2; otherwise none is added.
- **Why not `file:`.** Refused by mission constraint; `isSafeTabUrl` (`src/shared/url-safety.js:13`) is never widened.
- **Why not a loopback HTTP server.** Any web page in any jar can reach `127.0.0.1`; a new surface guarded only by token secrecy.
- **Cryptography.** The tokens are random bearer secrets from `crypto.randomBytes` (symmetric strength), not key exchange, signatures or TLS — no post-quantum decision applies.
- **Pre-made rulings for Leg 1:**
  - **A renders, the viewer's Save saves, and find works** (print opens a dialog; `[by-eye]`) → build A in Leg 2.
  - **A renders but find fails** → build A, record a Known Issue.
  - **Save does not reach the handler, or saves a `blob:`** → not a STOP by itself: Leg 2 serves Save from the same handler (the download request travels the tab's session) or, if Chromium routes it elsewhere, records the measured path and the policy row it meets (DD9). A Save that cannot be made to save at all IS a STOP (saving is a mission constraint).
  - **A does not render in the viewer under any scheme privilege set** → STOP. Escalate with the measured alternatives; the mission's split applies.

**DD2 — Fresh burner per file (operator ruling)**
- Each local PDF gets a new burner, minted by the CHROME as every burner is today (`makeBurner`, `jars-client.js`; the chrome's burner checks all read `tab.container.burner`). Main's `localPdf` create admits only an `isBurnerPartition` partition that no live `tabViews` entry or popup already uses (a fresh session, never a shared one). Opening the same file twice gives two tabs and two burners.
- Nothing persists — each exclusion re-cited and asserted in a Leg 2 test for a local-PDF tab:
  - the session snapshot keeps only persist-jar tabs (`session-snapshot.js:46-48`, `resolvePersistJar`);
  - closed-tab capture matches only persist jars (`closed-tab-capture.js`, positive allowlist);
  - history records only registered jars (`history-recorder.js:~112`).
- Restore: never restored (criterion); a restart drops the tab.
- Other URL consumers checked in Leg 2 with a test each: the media list (http(s) only in main), the vault icon (http(s) tuple), favicon, the page context menu (none expected for a PDF document).

**DD3 — The address bar shows the full path (operator ruling); the served address stays a token; Enter on it is a no-op (operator ruling)**
- The guest's real URL is the token address (DD1). Main holds `entry.localPdf = { displayPath, fileName }` on the tab's `tabViews` entry, and ONE helper substitutes the display path at EVERY site that pushes an address to the chrome: `did-navigate` (`guest-wiring.js:~929`), `did-navigate-in-page` (`:~990` — the viewer's `#page=` changes would otherwise overwrite the path with the token), `failureForChrome` / `crashForChrome`, and the adopt payloads. Source-scan pinned like `display-url.test.js` (every site through the one helper, neuter-verified). The path is cleaned (control/format characters) and capped like `addressForChrome`.
- **The flag travels with the tab.** The chrome marks its tab `localPdf: { displayPath }` at create, and every adopt carries it: `buildAdoptPayload` (`move-tab-payload.js:~84-100`) gains the entry as an argument and adds `localPdf` (also the window move), `buildRecoveryAdopts` (`chrome-recovery.js:~179-188`) passes it, and the chrome's adopt branch (`tab-controller.js`) sets it. A test per path: create, adopt via move, adopt via recovery. (Session restore is not a path: these tabs are never snapshotted.)
- **Security chip**: `deriveSecurityState` answers insecure for any non-https scheme (`shared/site-security.js:~88`), so `tab-security` is forced to `none` for a local-PDF entry.
- **Title**: the viewer sets the title from the PDF's metadata; the file name is used when the PDF has none. The `tab-title` push keeps `capTitle`.
- **Enter**: in `navigation-controller.js` `navigate()`, right after the empty-input return and BEFORE `toUrl`, Enter in a local-PDF tab whose value equals the pushed display path is a no-op (compared against the value, not a dirty flag, so an edit reverted to the same text is also a no-op); an edited value follows the normal rules for a burner tab. Today an unedited path becomes `https:///docs/…`, which parses to host `docs` (`search-engines.js` `normalizeHomePageInput`, probed 2026-12-17). Tests: a POSIX path, a path with a space, a Windows path, an edit reverted. No main-side backstop: the leaked address is a valid `https://docs/…` that `isSafeTabUrl` rightly admits, so main cannot tell it from a typed one (probed) — the defence is the chrome guard plus the flag surviving every adopt path.
- **Fail-closed chrome flows**: the chrome's `tab.url` holds the display path. Reload goes through main's `tab-navigate` `reload` (reloads the token URL). **Duplicate** is refused MAIN-side: `tab-history-snapshot` returns `null` for a local-PDF entry (its existing `null` branch, `register-tab-ipc.js:~581`), so it survives a lost chrome flag; the menu item is hidden for these tabs. Bookmarking is off as on any burner. Closed-tab capture never sees them (DD2).
- **Who sees what**: the path appears in the address bar, screenshots, the window title and the admin automation census. Jar keys cannot reach burner tabs (`src/main/automation/scope.js`). An admin `evaluate` of `location.href` returns the token URL — accepted and stated. A page cannot read the path (no page script in a PDF document); the viewer frame sees only the token address.
- **Downloads list**: the viewer's Save record carries the token URL as its `url` and persists in the downloads store; Retry refuses it (non-http). The record's displayed address is the file name, and the token is useless once its tab is gone (DD4 lifecycle). Leg 2 decides whether the stored `url` is replaced by the display form.

**DD4 — OS intake: one pending buffer, files beside URLs; tokens minted at delivery**
- **Argument split.** A pure `filterLaunchFiles` (beside `filterLaunchUrls`, `src/shared/launch-urls.js`) takes what `extractLaunchUrls` drops: absolute paths, and `file:` URLs with an empty or `localhost` host converted to paths with percent-decoding (`fileURLToPath`; the deb `.desktop` `Exec … %U` passes a path or an encoded `file:` URL, `LinuxTargetHelper.js:~223` — tested with a space and a non-ASCII name); never a flag, never a relative path (the dev argv carries `.`, `dev-launch.mjs:69`). **UNC paths (`\\host\share\…`) and `file://host/…` with any other host are refused** (a `stat` would open an SMB connection and leak credentials). Capped at 20; no de-duplication of the same file (two opens, two tabs).
- **New event.** macOS `open-file` (`event.preventDefault()`, buffered before ready) joins the same path.
- **Main-side admission.** Each candidate must be a regular file (`fs.statSync`, not a directory, FIFO or device) with a `.pdf` extension (case-insensitive). The magic is checked at serve time (DD1). A refusal is logged as a count only, never the path. Symlinks: decided at Leg 2 design (DD12 probe 6).
- **Buffer, handle, mint.** The pending buffer holds validated PATHS only (a sibling of `pendingLaunchUrls`, same `launchReady` gate). At delivery main stores each path under an opaque random **handle** owned by the target window record and pushes the handle; the chrome holds it behind the same boot barrier as external URLs (`external-urls-controller.js`, released after session restore). The serving **token** is minted only inside the `localPdf` create. No TTL runs during the restore: a handle lives until consumed by its create, its window closes, or a cap of 20 per window evicts the oldest. Handles are not secrets of the file (they open nothing by themselves) and are only accepted from the owning window's chrome (`gate.chrome`, sender's window). Bound token → revoked at the tab's `destroyed`; a moved tab keeps its webContents, so its token survives a move. A refused create (unknown or consumed handle, window closing) logs a count; it builds no view.
- **Delivery and create.** Main pushes the owning chrome `{ handle, displayPath, fileName }` per file (owner-routed, boot-gated like `open-external-urls`). The chrome never loads a path: it asks main to build the tab through a new `localPdf: { handle }` field on `tab-create` (one view-construction site, `register-tab-ipc.js`). `tab-create-validate.js` gains a `localPdf` branch that runs BEFORE the URL check (`:~56` requires a non-empty `url`): `url` absent, `trusted` exactly `false`, `restoreHistory` and `scriptOpened` refused, `handle` a string (non-string rejected first) of the handle shape, live, unconsumed and owned by the sender's window — through a new injected peek dep (the validator stays pure); partition per DD2. Main computes the token URL. Its return adds `localPdf` only when present (conditional spread, as `scriptOpened`), so the existing deep-equal tests (`tab-create-validate.test.js:~76,86`) stand; a new test covers the branch.
- **`renderer.js` stays within budget (1447 lines, budget 1448).** The chrome side extends `external-urls-controller.js` (it already owns the boot barrier and is constructed at `renderer.js:~1117`): its construction passes the bridge object in place of the `onOpenExternalUrls` arrow — a line-neutral change — and the controller subscribes to both pushes and calls `createTab(null, burner, { localPdf })` through the injected `createTab`. If that cannot stay line-neutral, Leg 2 names an extraction from `renderer.js` as a deliverable. No seam entry is added.

**DD5 — Drag-and-drop: toolbar / tab strip always; over a page only with a main-side witness (operator ruling)**
- **Over the tab strip / toolbar.** `webUtils.getPathForFile` (Electron 45.6.0, `electron.d.ts:~20897`) must receive the ORIGINAL `File`, and a `File` passed across `contextBridge` is a clone — so the chrome preload itself (isolated world) registers the `Files`-typed `dragover`/`drop` listeners on the strip and toolbar regions, calls `getPathForFile` there and sends the path on one literal channel (`gate.chrome`, a new `ipc-channel-table.js` row, `preload-channel-literals` coverage). No bridge method is added. Main re-validates exactly as DD4 (non-string rejected first). The listeners act only on `Files` drags, so the tab-reorder and bookmark handlers (`bookmarks-bar.js:925-930`, `tab-controller.js:713`) are unaffected — asserted in a test. A non-PDF is not opened.
- **Over a page.** The guest preload runs in the page's main world and a page may hold its IPC object (CLAUDE.md, *Web guests*), so anything a guest sends is page-chosen: a guest-forwarded path would let a hostile page open ANY readable `.pdf` in a burner. **Not built that way.** Leg 1 measures whether MAIN can witness a file drop over a guest by itself (e.g. a guest `input-event` / native drag event, or the chrome view receiving it). **Witness found** → over-page drop is built on it, gated "the page did not handle it" (the page wins), with Leg 1 measuring page-visible side effects of any `dragover` handling (cursor, drop overlays — the `guest-bookmark-drop.js:10-14` hazard). **No witness** → over-page drop is not built; the criterion is met over the toolbar / tab strip, and the drop over a page stays entirely the page's.
- **Never opened:** a non-PDF dropped anywhere.

**DD6 — Default-viewer control in Settings, per platform (operator ruling for Linux)**
- **Linux (deb, packaged).** Make default runs exactly `xdg-mime default goldfinch.desktop application/pdf` through `execFile` with fixed arguments and no shell; status is `xdg-mime query default application/pdf` compared to `goldfinch.desktop`. `src/main` has no `child_process` use today, so the one call site is source-scan pinned (one file, fixed arguments, no shell) like the `openExternal` pin. AppImage and dev builds: "not supported here", as the browser row does (`default-browser.js` `support()`).
- **Windows.** The control opens the existing Default Apps deep link — the `WIN_DEFAULT_APPS_URL` constant (`default-browser.js:11`) reused, not a second literal. Status is never claimed (`null`).
- **macOS.** No API an app may call; the row says where the setting is (Finder → Get Info → Open with → Change All). Status `null`.
- **Shape.** An Electron-free injected module beside `default-browser.js` (or an extension of it, Leg 3 design). New `registerInternalHandler` actions (`register-settings-ipc.js`) take NO page arguments; rows in `ipc-channel-table.js` (count updated in the test and CLAUDE.md); bridge entries in `internal-preload.js` and `renderer-globals.d.ts`. The row copy is a pure model like `default-browser-row-model.js`; the row's controller is extracted from `pages/settings.js` (as `settings-about-controller.js` was).
- **Reveal gate.** Not gated: one fixed command, no secret, no page input — consistent with `default-browser:make-default`. Stated because the Mission 24 ruling gates "runs a program" for downloaded files; this program is not one.

**DD7 — Packaging: offer, never take over (operator ruling for Windows)**
- **Linux and macOS** use electron-builder's `fileAssociations`, declared under the `mac` and `linux` configs ONLY (`platformPackager.js:~582-584` concatenates top-level and platform entries; NSIS reads only the `win` packager's, `NsisTarget.js:~739-740`), with a test pinning that no top-level or `win` `fileAssociations` exists (`{ ext: 'pdf', name: 'PDF Document', mimeType: 'application/pdf', role: 'Viewer' }`): the deb `.desktop` gains `MimeType=application/pdf` (`LinuxTargetHelper.js:~260-272`; only a deb build writes a `.desktop`, `FpmTarget.js:~225`, so Leg 3 checks a real deb with `dpkg-deb -x`, not `npm run pack`), and macOS gains `CFBundleDocumentTypes`. Neither makes Goldfinch the default.
- **Windows does NOT use the builder's NSIS association**: it writes `Software\Classes\.pdf` default = its own ProgID and its uninstall does not restore the previous default (`templates/nsis/include/FileAssociation.nsh:65-67, 99-101`, verified 2026-12-17). With nothing at top level or under `win`, no `APP_ASSOCIATE` is generated (Leg 4 confirms on the generated script), and `build/installer.nsh` writes instead: a `GoldfinchPDF` ProgID (`shell\open\command` passes `"%1"`), `Software\Classes\.pdf\OpenWithProgids` value `GoldfinchPDF`, and `Capabilities\FileAssociations\.pdf` = `GoldfinchPDF`. It never writes the `.pdf` default. Deletes stay inside `${ifNot} ${isUpdated}`.
- Drift guards: the ProgID and value names between `installer.nsh` and the module; `default-browser-packaging.test.js` extended; a pin that no NSIS association is generated.

**DD8 — Load-site inventory invariant (Flight 1 debrief, Recommendation 1)**
- A source scan lists every `loadURL(`, `.reload(`, `reloadIgnoringCache(`, `goBack(`, `goForward(` called on a GUEST webContents in `src/main/**` (about 20 sites today: `register-tab-ipc.js`, `register-download-ipc.js`, `register-overlay-ipc.js`, `guest-wiring.js`, `automation/nav.js`; the chrome view's load in `window-factory.js` and non-`wc` names like `engine.goBack` are excluded by an explicit list). Each site is classified as "writes `markOperatorNavigation`" or "exempt: <reason>", keyed by file + enclosing function, not raw count. A new guest load site fails the suite until classified.
- The local-PDF tab's first load enters as **exempt: initial load of a tab main created** (a load is not a download, so no download rule runs on it).

**DD9 — The local PDF meets Flight 1's download policy (traced at design, measured in Leg 1)**
- Traced through `decideDownload` (`pdf-open-policy.js:260-299`), assuming the Save is a download of the original URL from a committed burner web guest with no gesture and an empty initiator: rule 5c's `viewerSave` holds (`contentsUrl === url === chain0`, PDF-like), no marker, then rule 7 (`not-http`) → **save**. Leg 1 records the real `will-download` facts (contents, initiator, gesture, URL, chain, MIME) and confirms `isWebGuestWcId` is true for the tab.
- **Not covered by the trace**: a viewer Save that downloads a `blob:` (e.g. an annotated PDF) has `contentsUrl !== url`, so 5c blocks it when there is no gesture — this applies to http PDFs today too. Leg 1 measures it on both an http PDF and a local one; a block is a Known Issue against Flight 1's rule or a named rule change in Leg 2 with its own `decideDownload` test.

**DD10 — Every new channel joins the IPC table**
- New channels go into `ipc-channel-table.js` under their caller class: the chrome-drop intake (`gate.chrome`), the default-viewer actions (`internal`) — the 213-row count pin and CLAUDE.md move together. The `localPdf` create rides `tab-create` (no new row). The push to the chrome is main→chrome (no row). No guest channel is added unless DD5's witness path needs one.
- The ipc-gate invariant goes red otherwise; the row count is updated in the test and CLAUDE.md.
- Every refusal comparing an IPC-supplied value rejects a non-string first; tests send an array and an object through the real store.

**DD11 — Apparatus**
- **Dev launch.** The behavior spec runs on the dev launch with admin and dev-mint (operator standing preference), driven by env-key scripts.
- **Second-instance intake** is drivable in dev: `node scripts/dev-launch.mjs <absolute path>` with the same profile hands its argv to the running instance (the lock is keyed on userData, `docs/dev-testing.md:22-26`); the second launch mints no key (the loser exits first). Leg 1 confirms it.
- **Observation:**
  - the census reports the new tab, its display address and its burner;
  - `captureScreenshot` / `captureWindow` show the viewer;
  - `scroll` reaches the viewer;
  - `downloadsList` and the isolated downloads folder show Save (the viewer's Save click itself stays `[by-eye]` — the out-of-process frame cannot be clicked);
  - fixture files are in a scratch dir: a real PDF, a `.pdf`-named text file, a directory, a symlink.
- **Not drivable by automation:**
  - native drag-and-drop → HAT (the chrome-drop bridge and main re-validation are unit-tested);
  - OS double-click and "Open with" → packaged-build HAT;
  - the Settings default-viewer click on a packaged build → HAT. Its model is unit-tested.
- **New behavior spec `local-pdf`** (drafted at Leg 2 design, run at flight end): second-instance intake of a PDF; a fresh burner each; the display address; scroll; a non-PDF refused; a `.pdf`-named non-PDF refused at serve; the DD12 probes; close and restart → not restored; history and cookies of a persistent jar untouched.

**DD12 — Security assessment and named probes (mission criterion)**
- Assessment recorded in the flight log at Leg 1's end and re-checked at flight review. It answers what a web page, a local non-PDF and a second local PDF can each reach, against DD1–DD5.
- Probes. Each is a unit test where it can be one, and a behavior step where it needs the live app:
  1. A web page cannot navigate to the scheme: top-frame and frame both refused. `isSafeTabUrl` unchanged, `guardNav` unchanged.
  2. A web page cannot fetch, embed (`iframe`/`img`/`object`) or link-open the scheme: there is no handler on its session.
  3. Another local-PDF burner cannot load the first one's token: the handler and token are per-session.
  4. A non-PDF is refused at intake (extension) and at serve (magic): argv, second-instance, `open-file`, drop.
  5. A directory, a FIFO and a nonexistent path are refused.
  6. A symlink to a PDF is followed or refused: decided at Leg 2 design, tested either way.
  7. Nothing page-supplied chooses a path: the guest drop forward carries only what `webUtils.getPathForFile` gives for a real dropped file, plus DD5's residual.
  8. The token never reaches a guest other than its own tab, any log or the session snapshot; its place in the downloads store is DD3's decision.
  9. A UNC path and a `file://host/…` URL are refused before any filesystem call.

**DD13 — macOS: built, not hand-verified (operator ruling, 2026-12-17)**
- The operator has no Mac. macOS gets the `CFBundleDocumentTypes` association (DD7), the `open-file` intake (DD4, unit-tested with a fake `app`) and the "where the setting is" row (DD6). Nobody opens a PDF on a real Mac in this flight.
- The mission criterion is amended at flight approval: "verified on a packaged build on Linux and Windows; on macOS, built and pinned by unit and packaging tests, not hand-verified".

**DD14 — Docs and standing tax**
- **README:** opening local PDFs; making Goldfinch the default PDF viewer per platform.
- **CLAUDE.md:**
  - the scheme and its per-session handler;
  - the token store;
  - the intake split (`filterLaunchFiles`);
  - the drop rule;
  - the load-site invariant;
  - an Electron-bump line: re-run Leg 1's viewer-on-scheme, drop and Save premises.
- **`docs/dev-testing.md`:** the second-instance intake recipe.

### Prerequisites

- [x] Flight 1 merged (#333, `03fd150`): the download policy this flight's Save must pass (DD9).
- [x] Existing intake buffer, filters, default-browser module and NSIS include read and cited (Context above; `app-lifecycle.js:217-280`, `launch-urls.js`, `default-browser.js`, `build/installer.nsh`).
- [x] Windows machine available for the HAT, with a manual-dispatch build's installer (one-day artifact).
- [ ] Linux packaged build on this host with `HOME` and `XDG_CONFIG_HOME` redirected (CLAUDE.md, *Packaged build on a dev host*). `xdg-mime` present in WSLg: confirmed in Leg 1.
- [x] Downloads-dir isolation recipe for every live run (as Flight 1).
- [x] Behavior-run apparatus probed before the flight lands (dev launch, second-instance intake).

### Pre-Flight Checklist

- [x] Operator rulings recorded (burner per file, full path, page wins, Linux runs `xdg-mime`, HAT platforms)
- [x] Empirical questions assigned to Leg 1 with pre-made rulings (DD1, DD5, DD9)
- [x] macOS criterion disposition (DD13) agreed
- [x] Architect design review passed (cycle 1 and cycle 2: approve with changes, both applied; two-cycle cap reached — remaining judgement goes to operator approval)

---

## In-Flight

### Technical Approach

**Leg 1** measures, with temporary instrumentation removed before landing: the viewer on an app-served scheme in a burner guest (render, find, print, Save and its `will-download` facts incl. the `blob:` case on http and local); whether Shields' listeners see the scheme; whether `guardNav` sees main's loads and whether the viewer navigates a subframe to the token address; a main-side witness for a file drop over a guest, and the page-visible side effects of `dragover` handling; dev second-instance intake; `xdg-mime` on this host. It writes the decision table and the security assessment into the flight log, and lands fixture files.

**Leg 2** builds the mechanism and OS intake: scheme, token store, per-session handler, the `localPdf` create, the display-path helper and its sites, the Enter guard, argv / second-instance / `open-file` intake, the DD8 invariant, the DD12 probes, the `local-pdf` behavior spec and docs.

**Leg 3** (needs Leg 2's intake and re-validation) builds drag-and-drop per DD5's ruling: the toolbar / tab-strip drop, and the over-page drop only if Leg 1 found a witness. Its own leg because it depends on Leg 1's measurement and carries its own residual; it can shrink to the toolbar without touching Leg 2.

**Leg 4** builds packaging and the default-viewer control (independent of Legs 2-3 except the HAT; may run in parallel).

**Leg 5** is the HAT.

### Checkpoints

- [x] Leg 1 decision table + security assessment in the flight log; DD1/DD5/DD9 rulings applied
- [x] Local PDFs open from second-instance intake in a fresh burner, DD12 probes green
- [x] Packaging generates the association on each target; Settings row live
- [ ] `local-pdf` behavior spec passes; HAT (Linux, Windows) walked *(spec: 10/12, 2 deferred to the HAT; HAT: Windows walked, Linux skipped by the operator)*

### Adaptation Criteria

**Divert if**:
- DD1's STOP fires (the viewer does not run on any app-served scheme) → escalate; the mission's split applies.
- The viewer's Save from a local PDF cannot be let through without weakening Flight 1's no-click block.
- Over-page drop cannot be done without letting a page choose a path → toolbar-only (DD5's ruling), operator informed.

**Acceptable variations**:
- The scheme name, the token length (≥ 128 bits), and whether the create is a `tab-create` branch or a new channel.
- Folding the default-viewer actions into `default-browser.js`.
- Moving the DD8 invariant out of Leg 2 into its own small leg if Leg 2's design runs long.
- Symlink policy (DD12 probe 6), decided and tested.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses. This list will evolve based on discoveries during implementation.

- [x] `local-pdf-spike` — DD1/DD5/DD9/DD11 measurements (incl. `reload()` and `goBack` on the token tab against `guardNav`) on Electron 45.6.0 with temporary instrumentation (removed before landing); decision table and security assessment in the flight log; scratch fixture files; no product code.
- [x] `local-pdf-open` — the main-process half: scheme, handle/token store, handler, OS intake up to the `open-local-pdfs` push, the `localPdf` create, revocation, the display/security/privacy substitutions, persistence exclusions, the DD8 invariant, CLAUDE.md. *(Split from the original Leg 2 at leg design review, 2026-12-17.)*
- [x] `local-pdf-chrome` — the chrome half: preload, external-urls controller, `createTab` `localPdf` branch, adopt flag, Enter guard, duplicate hidden, the chrome consumers of `tab.url` (bookmark star, suggestions, site-info, privacy-panel rows — "Local file"), the `local-pdf` behavior spec, README, `docs/dev-testing.md`, the full live smoke.
- [x] `local-pdf-drop` — DD5 (Leg 1: no main-side witness, so toolbar / tab strip only): `Files` drop handled in the chrome preload's isolated world via `webUtils.getPathForFile`, one `gate.chrome` channel, main re-validation; a drop over a page stays the page's.
- [x] `pdf-default-viewer` — DD6 module + Settings row + DD7 packaging (Windows offer-only via `installer.nsh`) + generated-file checks + drift guards + docs.
- [x] `local-pdf-history-rearm` — *(added mid-HAT, 2026-12-18, operator option 2 after HAT step 8)*: the chrome's Back/Forward/Reload returns to a local PDF; the token is suspended (not deleted) on leave and re-armed only by the chrome's own history verb; deleted at destroy.
- [x] `hat-local-pdf` — packaged Linux (deb; AppImage once integrated) and Windows: open from the OS (cold and running), "Open with", the default-viewer control, drag-and-drop on the toolbar / tab strip, and over a page (incl. an upload zone) confirming the page keeps it, non-PDF refused, the Windows `.pdf` default untouched by install and uninstall; Flight 1's three `[by-eye]` carry-overs.

---

## Post-Flight

### Completion Checklist

- [ ] All legs completed
- [ ] Code merged
- [ ] Tests passing (`npm test`, `typecheck`, `lint`, `format:check` on the staged tree)
- [ ] Documentation updated

### Verification

- **Unit:**
  - `filterLaunchFiles`;
  - the token store (mint, bind, revoke, per-session, type refusals);
  - the handler (magic check, 404s, headers);
  - the intake admission (regular file, extension, caps);
  - the local-PDF create validation;
  - the DD8 invariant (count pinned, neuter-verified);
  - the default-viewer module per platform with fakes;
  - the packaging drift guards;
  - every new channel in the IPC table.
- **Behavior:** `/mission-control:behavior-test local-pdf` (new) at flight end. `web-compat-pdf` is re-run only if Leg 2 changes `decideDownload`.
- **HAT (`hat-local-pdf`):** Linux and Windows packaged builds. macOS per DD13 (not hand-verified).
