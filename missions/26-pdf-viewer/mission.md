# Mission: PDFs Open in Goldfinch

**Status**: completed

## Outcome

A PDF the operator meets — a link on a web page, a file on disk, a file dropped on the window — opens in a Goldfinch tab and is readable there, instead of landing in the downloads folder or in another program. Goldfinch shows up as a PDF viewer to the operating system on Windows, macOS and Linux, and can be made the default one wherever the operating system lets an application do that.

## Context

Operator request (2026-12-16): "i want to be able to view pdfs in the browser, including clicking links that open instead of downloading, and registering the browser as a pdf viewer."

Planned first as a sortie and escalated before any artifact was written: the request holds two independent clusters of design decisions (when to override a server's "download this", and how a tab may show a local file), and the local-file half is a new security surface. Operator ruling: one mission, two flights.

What exists today (cited):

- **Inline viewing of a PDF served as viewable already works** — Mission 14 Flight 1 DD5: `plugins: true` on the web guest branch (`src/main/register-tab-ipc.js:269`) and the frame-scoped, id-pinned PDF-viewer carve-out in `will-frame-navigate` (`src/main/guest-wiring.js:339`). The viewer is a subframe of the guest, not a separate webContents (measured, M14 F1 flight log, leg 04 premise check).
- **Every other PDF downloads.** A response with `Content-Disposition: attachment`, a PDF sent as `application/octet-stream`, and a link carrying the HTML `download` attribute all reach the session's `will-download` handler (`src/main/register-download-ipc.js:281`), which saves unconditionally. The `web-compat-pdf` behavior spec's step 4 currently PINS that an attachment PDF downloads (`tests/behavior/web-compat-pdf.md:32`); this mission reverses that behavior on purpose.
- **Each web session already has one shared `onHeadersReceived` listener** (`src/main/session-runtime.js:233`, installed for every jar and burner by `onSessionCreated`) — the seam Mission 14 named as the fallback for header-based PDF handling.
- **Goldfinch registers only `http`/`https` with the operating system** (`package.json` `build.protocols`); there is no file association. OS-handed launch arguments keep http(s) only (`src/shared/launch-urls.js:26`), and a tab may only load `http:`/`https:`/`about:blank` (`src/shared/url-safety.js:13`, the two-point hostile-URL boundary CLAUDE.md marks "NEVER widen").
- **A plain `file:` tab would be dangerous here**: the packaged build leaves Electron's `GrantFileProtocolExtraPrivileges` fuse on (`package.json` `build.electronFuses` does not turn it off), and with it Electron adds `--allow-file-access-from-files` (CLAUDE.md, *Launch switches*), which lets a local HTML document read other local files.

Operator rulings from planning (2026-12-16):

- **Links**: every PDF opens in the tab, always — including (a) `application/pdf` with `Content-Disposition: attachment`, (b) `application/octet-stream` whose file name ends `.pdf`, and (c) links carrying the HTML `download` attribute. Saving is the viewer's own Save control. ~~A setting turns this off and restores today's download behavior.~~ **Amended at Flight 1 planning (2026-12-16): no setting** — the operator dropped it once its effect was spelled out; server-requested PDFs always open.
- **A PDF link opens in the jar it was clicked from** (Flight 1 planning, 2026-12-16): logins work and nothing is fetched twice for an ordinary link; only local files (OS, drop) open in a burner.
- **Local files**: opened from the operating system (file association, "Open with", default app) on all three platforms, AND by dragging a `.pdf` onto a Goldfinch window. Typing a local path in the address bar is not in scope.
- **Where a local PDF opens**: a burner (throwaway) session, never a persistent jar.
- **Default-app control**: offered wherever the operating system supports it; where it does not, appearing in the operating system's own chooser is enough.
- No alignment flight.
- **`download`-attribute links** (2026-12-16, after the viability check): opened by fetching the same address again in the tab, in the same jar; a download that cannot safely be fetched again (a form-posted one) keeps saving. Documented limit: a one-time link may fail on the second fetch.
- **In-page `blob:` / `data:` PDFs are out of scope**: they keep downloading, stated as a known limit (a candidate later sortie).
- **The `GrantFileProtocolExtraPrivileges` fuse stays on** for this mission; local PDFs use a PDF-only mechanism instead.
- **AppImage passes once the operating system has integrated it**; the deb is the primary Linux check.
- **No-click downloads are blocked, every file type, silently** (Flight 1 planning, 2026-12-17): a page can no longer drop files into the downloads folder, or replace itself with a PDF through a `download` link, without the operator's click. A holding pattern until a better one (a visible notice and a per-site allow); the silence is a deliberate exception to Mission 14's "nothing fails silently" principle. A chrome toast was rejected because the guest view covers the chrome's toast layer (`register-overlay-ipc.js:856-860`).

## Success Criteria

- [x] Following a link to a PDF opens it in the tab whether the server marked it viewable, marked it as an attachment, sent it as generic binary with a `.pdf` name, or the link asked to download it (a form-posted download and an in-page `blob:`/`data:` PDF keep saving); no copy lands in the downloads folder unless the operator saves it. *(behavior-test-backed)* *(Met: see [mission debrief](mission-debrief.md), 2026-12-19.)*
- [x] From a PDF open in a tab, the operator can still save it to disk, and every other download the operator starts with a click — non-PDF files, the media panel's download, a download's Retry, the update installer — saves exactly as it does today. *(behavior-test-backed)* *(Met: see [mission debrief](mission-debrief.md), 2026-12-19.)*
- [x] A download a web page starts without the operator's click — of any file type — is blocked: nothing is saved, and a `download` link cannot make the page replace itself. A page navigating itself to a PDF still shows it, as for inline PDFs today. *(behavior-test-backed; amended in at Flight 1 planning, 2026-12-17)* *(Met: see [mission debrief](mission-debrief.md), 2026-12-19.)*
- [x] ~~With the setting off, every PDF case above downloads exactly as it did before this mission.~~ *Retired 2026-12-16 at Flight 1 planning: operator ruling, no setting.*
- [x] Opening a `.pdf` from the operating system — double-click when Goldfinch is the default, or "Open with Goldfinch" — shows it in a Goldfinch tab, whether or not Goldfinch was already running; verified on a packaged build on Linux (the deb; the AppImage once the operating system has integrated it — the app does not control AppImage desktop integration) and Windows; on macOS, built and pinned by unit and packaging tests, not hand-verified. *(packaged-build HAT; macOS wording amended 2026-12-17 at Flight 2 planning — operator ruling, no Mac available)* *Linux amended 2026-12-18 at the Flight 2 debrief, operator ruling: the packaged deb walk was skipped. The proof is the dev-build `local-pdf` behavior run plus the deb's generated association (Flight 2 Leg 5); Windows was walked on the packaged installer.* *(Met as amended: Windows packaged; Linux by the dev-build proof; macOS built and pinned. See [mission debrief](mission-debrief.md).)*
- [x] Dragging a `.pdf` file onto a Goldfinch window — over the page or over the browser's own toolbar — opens it in a tab, and dragging any other kind of file does not open it. *(HAT: the automation surface cannot synthesize a native drag-and-drop)* *(Met as amended by DD5: over the tabs and the address bar; a drop over a page stays the page's, because Flight 2 Leg 1 found no main-side witness. Several drag cases not checked by hand. See [mission debrief](mission-debrief.md).)*
- [x] A local PDF opens in a throwaway session: nothing about it reaches a persistent jar's history, cookies or storage, and it is not restored as a local file after the operator closes it. *(Met: see [mission debrief](mission-debrief.md), 2026-12-19.)*
- [x] Showing local PDFs gives no web page and no local non-PDF file a way to read local files or reach a tab it could not reach before; the mechanism is a named design decision with a recorded security assessment, and the two-point hostile-URL boundary stays closed to every other local file. Proven by named probes: a web page cannot navigate to, fetch or embed the address a local PDF is served at; a local file that is not a PDF is refused at every entry point (OS, drop); nothing page-supplied chooses a path. *(Met: see [mission debrief](mission-debrief.md), 2026-12-19.)*
- [x] Where the operating system allows an application to make itself (or ask to be made) the default PDF viewer, Goldfinch offers that control; where it does not, the operator is told where the operating system's own setting is. *(Met: see [mission debrief](mission-debrief.md), 2026-12-19.)*

## Stakeholders

- **The operator** — daily-driver use: PDFs from papers, invoices and manuals should read in place, and Goldfinch should be a reasonable answer to "what opens PDFs on this machine".
- **Automation consumers** (Goldfinch MCP surface) — a PDF tab should stay as observable as it is today; local-file tabs must not widen what any key can reach.
- **Project security posture** — the two-point hostile-URL boundary, the guest sandbox and the narrow PDF-viewer carve-out are standing invariants; this mission adds to them only through named, assessed decisions.

## Constraints

- **The hostile-URL boundary is not widened to `file:`.** Local PDFs reach a tab through a mechanism that can only ever deliver a PDF, assessed as a security decision (Flight 2). `isSafeTabUrl` is not changed to admit local files.
- **Guests stay `sandbox: true`**; the PDF-viewer carve-out stays frame-scoped and id-pinned. Any change to either is a named design decision with a security assessment.
- **Local PDFs open only in a burner session** (operator ruling).
- **Chrome-fetch invariant holds**: no page-controlled URL is fetched outside its owning jar's session — opening an attachment PDF inline must load it in the same jar that asked for it.
- **Saving never goes away**: the viewer's Save control and every existing download path keep working.
- **Electron-bump standing tax grows**: whatever measured Chromium/Electron behavior the PDF handling relies on (header handling, `will-download` behavior, the viewer's Save path, OS open events) is re-run on an Electron bump, listed beside the existing `node:sqlite` / isolation / TLS items.
- **Every new main-process channel joins the IPC caller-class table** (`ipc-channel-table.js` and its invariant test), and a drop or OS-handed path is re-validated in main — a guest-side hint is never the trust path (web guests run `contextIsolation:false`).
- **Measure on the pinned Electron (45.6.0)**, not on figures quoted from 45.3.x.
- **Programmatic downloads are never turned into tabs**: the media panel's download, a download's Retry and the update installer (all `downloadURL` callers: `register-download-ipc.js:131`, `register-download-ipc.js:374`, `main.js:2293`) save as they do today.
- **Packaged builds are tested with `HOME` and `XDG_CONFIG_HOME` redirected** on a dev host (CLAUDE.md, *Packaged build on a dev host*); installing a real file association on the operator's machine is a HAT step the operator performs.

## Environment Requirements

- Local Electron development environment (Electron 45.x, electron-builder toolchain in repo); `npm run dev:automation` with `GOLDFINCH_AUTOMATION_DEV_MINT=1` for behavior tests (operator standing preference; not the registered `goldfinch-dev` server)
- The existing `tests/behavior/fixtures/web-compat/serve.mjs` PDF endpoints, extended for the new cases
- Packaged builds (deb, AppImage) for Linux file-association testing; Windows and macOS builds from a manual dispatch run's one-day artifacts for the HAT
- A GUI session (WSLg here) for drag-and-drop and OS "Open with"

## Open Questions

- [x] `download`-link behavior and `blob:`/`data:` scope → operator rulings above.
- [x] Interception: rewrite the response at the session's header listener, divert at `will-download`, or both (the `download`-attribute link never navigates, so header rewriting alone cannot reach it)? → Flight 1 design decision. *(Answered in Flight 1: see its `flight.md`.)*
- [x] Does the viewer's own Save control route through `will-download`, and how is it told apart from a link download so it is never itself turned back into a tab? → Flight 1 premise check, run FIRST: the rest of Flight 1 depends on it. Also measured there: whether a rewritten attachment/octet-stream response really reaches the viewer (Mission 14 named header rewriting as a fallback but never measured it). *(Answered in Flight 1: see its `flight.md`.)*
- [x] Does a `download` link to a PDF open in the same tab or a new one? → Flight 1 design decision. *(Answered in Flight 1: see its `flight.md`.)*
- [x] Local-file mechanism: a dedicated read-only scheme that serves only bytes that are a PDF, a dedicated session, or another shape — and how the viewer, Save, print and find behave on it. Whether the built-in viewer runs at all on a non-http address is unmeasured. → Flight 2 opens with a spike that decides the mechanism before any design is built (security assessment). *(Answered in Flight 2: see its `flight.md`.)*
- [x] What a "burner" means for a local PDF (a fresh burner per file, or one shared), and how it behaves on session restore. → Flight 2 design decision. *(Answered in Flight 2: see its `flight.md`.)*
- [x] Per-platform default-viewer control (Linux `xdg-mime`/`.desktop` `MimeType`, Windows Default Apps deep link, macOS Launch Services) and what Settings shows on each. → Flight 2 design decision. *(Answered in Flight 2: see its `flight.md`.)*
- [x] Which address the tab shows for a local PDF, and whether that address is ever exposed to page script or automation. → Flight 2 design decision. *(Answered in Flight 2: see its `flight.md`.)*

## Known Issues

- [ ] **Blocked no-click downloads give no sign** — operator ruling at Flight 1 planning (2026-12-17). Follow-up (a sortie candidate after this mission): a visible notice (downloads indicator or an address-bar icon) and a per-site "allow automatic downloads" pattern. Until then a page whose download is blocked looks broken with no explanation.
- [ ] **User activation window** — Chromium counts a download as clicked for a few seconds after any real click, so one click on a hostile page lets it start downloads for that long; and a real click followed by a slow export (over ~5 s before the download starts) is blocked silently. Accepted at Flight 1 planning (2026-12-17); the follow-up's notice + allow pattern is the remedy.

- [ ] **Annotated Save writes an empty file**: found in Flight 2 Leg 1 on 2026-12-17. The viewer's Save after an annotation goes through the system save picker, because Electron 45's defaults enable `PdfUseShowSaveFilePicker`. On this WSLg host the file it wrote was **0 bytes**, on http PDFs and local ones alike. It fires no `will-download`, so the download policy never sees it, and it bypasses the downloads folder. This was not caused by this mission. Next step: check it on Windows during the Flight 2 hands-on test (HAT), then decide whether it's a WSLg portal problem or needs fixing (for example, turning that feature off). Tracked as squawk 0251 (mission debrief, 2026-12-19).

## Flights

> **Note:** These are tentative suggestions, not commitments. Flights are planned and created one at a time as work progresses. This list will evolve based on discoveries during implementation.

- [x] Flight 1: PDF links open in the tab *(landed 2026-12-17, PR #333; the on/off setting was dropped by operator ruling, and no-click downloads are now blocked)* — header/download interception for attachment, octet-stream `.pdf` and `download`-link PDFs in every jar and burner; saving and every existing download path preserved; `web-compat-pdf` rewritten for the new behavior.
- [x] Flight 2: Goldfinch as the system PDF viewer *(landed 2026-12-18, PR #334; a dedicated `goldfinch-file` scheme on a fresh burner per file; Windows HAT walked, Linux HAT and the uninstall check skipped by the operator) (opens with the mechanism spike, which depends on nothing in Flight 1; if the spike shows the viewer needs a heavier mechanism, Flight 2 splits into "mechanism, burner and intake" and "per-platform packaging and default-viewer control")* — the assessed local-PDF mechanism in a burner session; file associations on Windows, macOS and Linux; cold launch, second-instance and macOS `open-file` intake; drag-and-drop onto the window; the default-viewer control where the OS supports it; packaged-build HAT on all three platforms.
