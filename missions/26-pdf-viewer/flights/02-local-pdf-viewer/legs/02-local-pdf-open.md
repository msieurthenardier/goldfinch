# Leg: local-pdf-open

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

**The main-process half of opening a local PDF.** This was split from the original Leg 2 at its design review (2026-12-17); the chrome half is Leg 3, `local-pdf-chrome`.

This leg builds:
- the scheme, the handle/token store and the per-session handler;
- the OS intake: a cold launch's arguments, a second launch's arguments (`second-instance`), and macOS `open-file`, up to and including the `open-local-pdfs` push to the owning chrome;
- the validated `localPdf` create in `tab-create`;
- revocation;
- every main-side display, security and privacy substitution;
- the persistence exclusions;
- the load-site inventory invariant (DD8);
- the CLAUDE.md bullets.

Everything here is unit-testable without the chrome. **The seam** is the `open-local-pdfs` payload and the `tab-create` `localPdf` contract, both pinned by tests here and consumed by Leg 3.

**Leg 3 owns:**
- the preload, the controller and the `createTab` branch;
- the adopt flag on the chrome tab, the Enter guard, the duplicate menu item;
- the chrome's consumers of `tab.url`: the bookmark star, suggestions, site-info, and the privacy panel's Connection and "Active on" rows;
- the behavior spec, README, `docs/dev-testing.md` and the full live smoke.

## Context

**Leg 1 measured the premises** on Electron 45.6.0. Its decision table and the "Leg 2 design inputs" list are in the flight log:
1. The viewer renders, finds, scrolls, prints and Saves on `goldfinch-file://<token>/<name>` with privileges `{ standard: true, secure: true }`. `stream`, `supportFetchAPI` and `corsEnabled` are NOT needed.
2. A standard scheme lowercases the host, so **the token is lowercase hex**.
3. Main's own `loadURL`, `reload`, `goBack` and `goForward` fire no `will-navigate`. Page-initiated top-frame and iframe navigation to the scheme is refused by the unchanged `guardNav`. The viewer's subframe needs no new carve-out.
4. Shields' listeners see the scheme. `recordRequest` records the token as first party; the privacy panel shows "Active on <token>" and "Not secure — HTTP", and counts the viewer extension id as a third-party domain.
5. With no metadata title, the title falls back to the file name. There is no favicon.
6. Plain Save is a normal download through the tab's session (it hits the handler again). `decideDownload` decides it by rule 7 (`not-http`): **save**. No policy change is needed.
7. The viewer never sent a Range request (24 MB in one GET), so Range/206 is unit-tested only.
8. A same-session sub-resource (`img`) does reach the handler. So **the token is revoked when the tab leaves the token address, and at `destroyed`**.
9. A dev `second-instance` argv contains `.` and Chromium switches; `filterLaunchFiles` drops both.

**Flight design decisions in force**: DD1, DD2, DD3 (main half), DD4, DD8, DD10, DD12.

**Unchanged by this leg:**
- No file under `src/renderer/` or `src/preload/`.
- The IPC channel table gains NO row: the create rides `tab-create`, and the push is main→chrome.

## Inputs

- **Scheme and session:**
  - `src/main/main.js:256`: `protocol.registerSchemesAsPrivileged([`.
  - `src/main/app-lifecycle.js:~407-421`: the session-scoped `protocol.handle` pattern.
  - `src/main/media-proxy-handler.js:~79`: `new Response(upstream.body, …)`.
  - `src/main/media-proxy-tokens.js:32,59`: injectable `randomBytes`. That file mints base64url, which this leg must NOT copy.
- **Intake:**
  - `src/main/app-lifecycle.js:217-280`: `pendingLaunchUrls`, `deliverLaunchUrls`, `intakeLaunchUrls`, and the `second-instance` / `open-url` listeners at `:275-279`.
  - The push: `queueChromeSend(target, () => ['open-external-urls', { urls }])`.
  - `src/shared/launch-urls.js`: `filterLaunchUrls`, `extractLaunchUrls`, `MAX_LAUNCH_URLS`.
- **Create:**
  - `src/main/register-tab-ipc.js:232-394`:
    - `'tab-create'`;
    - `validateTabCreate(` at `:237`, which runs BEFORE `gate.requireChrome(event)` at `:291`;
    - the burner WebRTC branch at `:301`;
    - `rec.tabViews.set(wcId, {` at `:333`;
    - `navigationHistory.restore` at `:385`;
    - `loadURL(url)` at `:394`.
  - `src/main/tab-create-validate.js:44-56`: the URL refusal at `:56`, and the `scriptOpened` conditional-spread pattern.
- **Display:**
  - `src/main/guest-wiring.js`:
    - `'did-navigate'` at `:878` (main frame);
    - the `tab-did-navigate` push at `:929`;
    - `tab-security` at `:975`;
    - the `tab-did-navigate-in-page` push at `:990`;
    - the destroyed forgets at `:649-653`.
  - `src/shared/display-url.js`: `addressForChrome`, `failureForChrome`, `crashForChrome`, `capTitle`.
  - `src/main/move-tab-payload.js:84-90`: `buildAdoptPayload(p, wc)`.
  - `src/main/chrome-recovery.js:175-188`: `buildRecoveryAdopts`, which holds the entry.
  - `src/main/register-tab-ipc.js:571-581`: `'tab-history-snapshot'`.
  - `src/main/register-tab-ipc.js:1240-1258`: `tab-navigate` `loadURL` gates on `isSafeTabUrl` for a web tab.
- **Privacy:**
  - `src/main/session-runtime.js`:
    - `blankAggregate` at `:86`;
    - `recordRequest` at `:149` (main-frame branch `:149-154`, which sets `firstParty` and `secure`);
    - the `onBeforeRequest` first-party fallback at `:200`;
    - the third-party `classify` at `:172`.
  - `src/main/site-cookies.js` (`siteOf`, http(s) only).
- **Persistence:**
  - `src/main/session-snapshot.js:46-48`;
  - `src/main/closed-tab-capture.js` (positive allowlist);
  - `src/main/history-recorder.js:~112-128`.
- **Inheritance:** `src/shared/inherit-container.js:18-20`. A burner source gives `freshBurner: true`.
- **DD8 pattern:** `test/unit/download-policy-wiring-invariant.test.js`.
- **Fixtures:** `tests/behavior/fixtures/local-pdf/make-fixtures.mjs` (Leg 1).

## Outputs

- **New modules** (Electron-free, injected deps, CJS):
  - `src/main/local-pdf-store.js`
  - `src/main/local-pdf-handler.js`
  - `src/main/launch-files.js`
- **Wiring:**
  - `main.js`: scheme registration and store construction;
  - `app-lifecycle.js`: intake and `dropWindow` at window close;
  - `register-tab-ipc.js` and `tab-create-validate.js`: the create and the snapshot refusal;
  - `guest-wiring.js`: the display helper sites, `tab-security`, revocation;
  - `move-tab-payload.js` and `chrome-recovery.js`: `localPdf` on the adopt payloads;
  - `session-runtime.js`: privacy suppression.
- **Tests:** new suites for the three modules and `test/unit/load-site-inventory.test.js`, plus additions to the existing suites named in Files Affected.
- **Docs:** `CLAUDE.md`.

## Acceptance Criteria

1. **Scheme.** `goldfinch-file` is registered in the one `registerSchemesAsPrivileged` call with exactly `{ standard: true, secure: true }`. A test pins the privileges and that the array has three entries.

2. **Store** (`local-pdf-store.js`, injected `randomBytes`).
   - **Handles:**
     - `addHandle(windowId, path, displayPath, fileName)` returns an opaque lowercase-hex handle.
     - Handles are kept per window, capped at 20 per window with the oldest evicted.
     - `peekHandle(handle, windowId)` is non-consuming.
     - `takeHandle(handle, windowId)` consumes it and refuses another window's handle.
     - `dropWindow(windowId)` drops all of a window's handles.
   - **Tokens:**
     - `mintToken(path, fileName)` returns 192 bits of lowercase hex, pinned `/^[0-9a-f]{48}$/`. That is a 48-character host label, under the 63 limit, and it was measured live in Leg 1.
     - `bind(token, wcId, partition)`.
     - `resolve(token, partition)` answers the path only for the bound partition.
     - `revoke(token)` and `forgetWc(wcId)`.
   - **Type refusals.** Every method rejects a non-string handle, token or path BEFORE comparing; it never throws and answers `null`/`false`. Tests send an array and an object through the real store, not a mock.

3. **Handler** (`local-pdf-handler.js`, injected `fs`).
   - **What it serves.** It serves only `goldfinch-file://<live token>/<name>` for a token bound to the partition it was installed on. It opens the file **once**, `fstat`s the descriptor and refuses a non-regular file. It reads the first 5 bytes with `fs.readSync` at an explicit position 0 and refuses anything not `%PDF-`.
   - **Responses.**
     - `200` with `Content-Type: application/pdf`, `Content-Disposition: inline; filename="<name>"`, `Content-Length` and `Accept-Ranges: bytes`.
     - A Range request gets `206` with `Content-Range`; an unsatisfiable range gets `416`.
     - The body is `Readable.toWeb(fs.createReadStream(null, { fd, start, end, autoClose: true }))` or an equivalent pull stream.
     - The descriptor is closed on every path: refusal, error, end and **cancel**.
   - **`404`, with no file bytes in the body:** a wrong-case token, an unknown token, a revoked token, another partition's token, a directory, a FIFO, a missing file, `fake.pdf`, `report.txt`.
   - Unit-tested against Leg 1's fixtures generated into a temp dir, including a cancellation test that checks the fd is closed.

4. **Intake** (`launch-files.js` + `app-lifecycle.js`).
   - **`filterLaunchFiles(candidates, { platform, path })`** admits:
     - paths absolute for THIS platform: `path.posix.isAbsolute` on linux/darwin, `path.win32.isAbsolute` drive paths on win32;
     - `file:` URLs with an empty or `localhost` host, converted with `fileURLToPath` (percent-decoded).

     It refuses, all **before any filesystem call**:
     - relative paths, `.` and anything starting with `-`;
     - a `C:\…` string on linux/darwin;
     - UNC paths (`\\host\…`) and `file://<other host>/…`;
     - any NUL or control character.

     Paths are NOT trimmed, because a trailing space is part of a name. The list is capped at 20 and not de-duplicated.
   - **`extractLaunchFiles(argv)`** applies `filterLaunchFiles` to `argv.slice(1)`, like `extractLaunchUrls`.
   - **`admitLaunchFile`** (injected `fs`):
     - requires a regular file (`statSync`, which follows a symlink to its target; not a directory, FIFO or device) with a case-insensitive `.pdf` extension on the given name;
     - admits a symlink to a regular PDF, served from its resolved target;
     - refuses a dangling symlink. That decides DD12 probe 6.

     A refusal is logged as a count only, never the path.
   - **Wiring:**
     - Cold argv, `second-instance` argv and macOS `open-file` all feed one pending-paths buffer beside `pendingLaunchUrls`, behind the same `launchReady` gate.
     - `open-file` registers at the top level beside `open-url` (`:276`), calls `event.preventDefault()`, and is buffered before ready.
     - At delivery, `addHandle` registers each path under the target window, and `open-local-pdfs` is pushed through the same `queueChromeSend` route as `open-external-urls`.
     - A URL and a file in one launch both arrive.
     - A window's handles are dropped at its close.
   - Unit tests use a fake `app` and registry, on the pattern of the existing intake tests.

5. **Create.**
   - **Validator.** `tab-create-validate.js` gains a `localPdf` branch BEFORE the URL check. It requires:
     - `localPdf` a plain object whose `handle` is a string (a non-string is rejected first);
     - `url` absent;
     - `trusted === false`;
     - `restoreHistory` and `scriptOpened` absent;
     - an `isBurnerPartition` partition;
     - `peekLocalPdfHandle(handle) === true`.

     It returns `{ …, localPdf: { handle } }` only on that branch (a conditional spread), so the existing deep-equal tests stand.
   - **The dep is built per call at the call site**, because the validator runs at `:237`, before `requireChrome` at `:291`:

     `peekLocalPdfHandle: (h) => { const r = gate.requireChrome(event); return !!r && store.peekHandle(h, r.win.id); }`

     It answers `false` and never throws when there is no record.
   - **Main.** After the record is resolved, main refuses the create when the partition is already used by any live `tabViews` entry or popup. That check is in main, not the pure validator. Otherwise main builds the view with the unchanged web prefs, then:
     - takes the handle with the SAME window id (`takeHandle(handle, rec.win.id)`);
     - mints the token and binds it to the wcId and partition;
     - installs the handler on that session: check `isProtocolHandled` first, `try`-wrapped, and on a failure refuse the create and destroy the view;
     - sets `entry.localPdf = { displayPath, fileName, token }`;
     - calls `loadURL('goldfinch-file://<token>/<encodeURIComponent(name)>')`.

     A refused create returns `null` and builds no view.
   - **Tests** go THROUGH the real `tab-create` handler with a real gate (`makeTestGate`), not the validator alone. They cover:
     - every refusal, including an array and an object as the handle;
     - a handle from another window;
     - no sender record;
     - a partition already in use;
     - a trusted create carrying `localPdf`;
     - `restoreHistory` together with `localPdf`;
     - a handle used twice.

6. **Lifecycle.**
   - **Revocation.** The token is revoked at the tab's `destroyed`. It is also revoked at a main-frame `did-navigate` (`guest-wiring.js:878`) to any URL whose scheme, host and path differ from the token's own address, ignoring the fragment. `#page=` changes arrive as `did-navigate-in-page` and never revoke. A load-failure `chrome-error:` document also revokes; that is intended, and Retry then 404s.
   - **Leaving the address** clears `entry.localPdf`. The `tab-did-navigate` payload then carries `localPdf: null`, while a local-PDF commit carries `{ displayPath }`, so the chrome can keep its flag current.
   - **Back to a revoked address** shows the handler's 404. This residual is accepted: reopen the file from the OS.
   - **A moved tab** keeps its token (same webContents).
   - **The session-keyed residual is stated.** `protocol.handle` exposes no requesting webContents, so `resolve` keys on the partition. While the token is live, no other page shares that partition:
     - the tab shows the PDF, and any navigation away revokes;
     - a page opened from a burner tab gets a FRESH burner (`inherit-container.js:18-20`);
     - the create refuses a partition already in use.
   - Unit-tested.

7. **Display, security and privacy (main half).**
   - **One helper**, `chromeAddressFor(entry, url)`. For a local-PDF entry it returns the display path, cleaned of control and format characters and capped like `addressForChrome`; otherwise it returns `addressForChrome(url)`. It is used at:
     - `tab-did-navigate`;
     - `tab-did-navigate-in-page`;
     - the load-failure and crash pushes;
     - `buildAdoptPayload(p, wc, entry)`, which gains the entry argument (the move path passes it) and adds `localPdf: { displayPath }` only when present;
     - `buildRecoveryAdopts`, which passes `localPdf`.
   - **A source-scan pin** (the pattern of `display-url.test.js`) asserts every site calls the helper. It is neuter-verified.
   - **`tab-security`** is `none` for a local-PDF entry.
   - **Privacy suppression.** `session-runtime.js` takes an injected `isLocalPdfWc(wcId)`, or a `goldfinch-file:` scheme test. For those requests:
     - `recordRequest`'s main-frame branch (`:149-154`) records NO first party and no `secure`;
     - the `onBeforeRequest` fallback (`:200`) derives none;
     - no third-party domain is counted.

     So `tab.privacy.net.firstParty` is `''` for the tab.
   - **Cookies card.** `siteOf` answers "no site" for the token URL; this is stated and tested.
   - The chrome's own Connection and "Active on" rows read `tab.url` (`privacy-controller.js:380-388`, `:528-535`), so they belong to Leg 3. The FD has already ruled that the Connection row reads **"Local file"**, and that there is no "Active on" row.
   - Unit-tested at the `guest-wiring`, `move-tab-payload`, `chrome-recovery` and `session-runtime` levels.

8. **Push contract.** The `open-local-pdfs` payload is `{ files: [{ handle, displayPath, fileName }] }`. `displayPath` is cleaned and capped, and `fileName` is capped. It carries no token and no uncleaned path. A unit test pins the shape at the intake.

9. **Main-side backstops for Leg 3's chrome guards.** Each is unit-tested.
   - **Duplicate.** `tab-history-snapshot` returns `null` for a local-PDF entry (`register-tab-ipc.js:571-581`).
   - **Raw paths.** `tab-navigate` `loadURL` already refuses a raw path through `isSafeTabUrl` (`register-tab-ipc.js:1257`). A test asserts this for `/docs/a.pdf` and `C:\x\a.pdf`.
   - **The `https://docs/…` leak** is the chrome's to stop, with Leg 3's Enter guard (flight DD3).

10. **Persistence (DD2).** For a local-PDF entry, each of these is unit-tested, with the existing gate cited:
    - the session snapshot drops it;
    - closed-tab capture drops it;
    - the history recorder records nothing;
    - the media list, the vault icon and favicon do nothing with the token URL.

11. **DD8 load-site inventory.** `test/unit/load-site-inventory.test.js` scans `src/main/**` for the following calls on a guest webContents:
    - `loadURL(`;
    - `.reload(`;
    - `reloadIgnoringCache(`;
    - `goBack(` and `goForward(`, including through the `navigationHistory.` receiver;
    - `navigationHistory.restore(`.

    There are about 12 sites today:
    - `register-tab-ipc.js` 385, 394, 1232, 1284, 1292, 1297, 1302, 1305;
    - `guest-wiring.js` 827;
    - `register-overlay-ipc.js` 1061;
    - `register-download-ipc.js` 360;
    - `automation/nav.js` 61, 84, 105, 125.

    **Exclusions.** An explicit list names the non-guest receivers: the chrome view's reload in `window-factory.js`, `engine.goBack`, and the `mcp-tools.js` names.

    **Classification.** Each site is classified by file plus enclosing function as either `marks` or `exempt: <reason>`. The local-PDF create's load is `exempt: initial load of a tab main created`.

    **Failure and pinning.** An unclassified new site fails the test. The test is neuter-verified with a fake site in a fixture string. The total count is pinned, and the per-file counts are listed in the test.

12. **CLAUDE.md** gains:
    - one bullet under the two-point boundary section covering:
      - the `goldfinch-file` scheme with `{standard, secure}`;
      - the per-session handler and the lowercase-hex token;
      - the revoke rules and the session-keyed residual;
      - "never widen `isSafeTabUrl`; `guardNav` unchanged";
    - the intake split: `filterLaunchFiles` beside `filterLaunchUrls`, handles per window, tokens minted at create;
    - the display helper and the privacy suppression;
    - the DD8 invariant;
    - on the Electron-bump list: "re-run the `local-pdf` behavior spec (viewer on an app scheme with `{standard, secure}`; host lowercasing)".

13. **Live check (main half).** Run a dev launch with admin and dev-mint, with downloads isolated.
    - **Stand-in for the chrome.** Leg 3's controller does not exist yet, so use admin chrome `evaluate` and a temporary chrome listener (removed before landing):
      1. capture the `open-local-pdfs` push;
      2. invoke `tab-create` with `{ localPdf: { handle }, partition: 'burner:<n>', trusted: false }`;
      3. adopt the result into the strip, or use any route that yields a visible tab.
    - **Steps:**
      1. `node scripts/dev-launch.mjs <scratch>/fx/real.pdf` produces the push.
      2. The create renders the viewer.
      3. `enumerateTabs` reports the tab.
      4. An http fixture page cannot reach the token: a top-frame navigate, an iframe, `fetch` and `img` all fail.
      5. Navigating away, then `goBack`, gives a 404.
      6. Its privacy state carries no token.
    - Record the results in the flight log. Remove every temporary hook, and stop only the processes you started.

14. **Gates on the staged tree** (`git add` first): `timeout 600 npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` all pass. `git diff --stat -- src/renderer src/preload` is empty.

## Verification Steps

- **Unit:** run `timeout 600 npm test`. Name the new test files and their counts in the flight log.
- **Pins:** neuter-verify the DD8 and display pins (a temporary mutation turns each red, then revert), and record it.
- **Live check:** per AC 13.
- **Working tree:** `git status --short` lists only the files named in Files Affected, plus the flight artifacts.

## Implementation Guidance

1. **Pure modules first** (store, handler, `launch-files`), test-first.
2. **Validator branch, then the main create.** Keep ONE view-construction site. The `localPdf` branch reuses the web prefs and the burner WebRTC branch (`:301`) unchanged. The handler closes over the store and the session's partition.
3. **Intake.** Extend `app-lifecycle.js` beside the URL buffer. Never log a path.
4. **Display helper and its sites**, then the adopt and recovery payloads, then `tab-security` and the privacy suppression.
5. **Backstops and persistence tests.**
6. **The DD8 test.**
7. **CLAUDE.md.**
8. **Live check last.** Use the scratch dir `<session-scratch>/f2l2` and generate the fixtures there.

Every live run follows the operator's standing rules:
- dev mode (`dev:automation` with `GOLDFINCH_AUTOMATION_DEV_MINT=1`), with the key captured per launch and env-key scripts;
- never the registered `goldfinch-dev` / `goldfinch` MCP servers;
- the downloads folder isolated;
- stop only processes you started;
- committed artifacts use `<session-scratch>` / `<repo>`, never an absolute home path (`path-hygiene.test.js`).

## Edge Cases

- **A file deleted or replaced between intake and create:** the serve-time `fstat` and magic check refuse it with a 404. No crash.
- **A very long path:** the display is capped (8,192 units with an ellipsis).
- **A path with control or bidi characters:** cleaned for display only; the real path is untouched.
- **A window that closes before its chrome asks:** `dropWindow` runs, and the create refuses.
- **A crash-paused chrome:** the push is dropped. The handle stays until the window closes, within the cap.
- **The same file opened twice:** two handles, two tabs, two burners, two tokens.
- **Navigate away, then Back:** a 404 (AC 6).
- **macOS `open-file` before ready:** buffered.
- **Chrome recovery or a move:** `localPdf` rides the adopt payloads (AC 7), and the token stays bound to the same webContents.
- **A `localPdf` entry's `restoreHistory` snapshot is never produced** (AC 9), so Reopen Closed Tab and Duplicate never see it.

## Files Affected

- **New:**
  - `src/main/local-pdf-store.js`
  - `src/main/local-pdf-handler.js`
  - `src/main/launch-files.js`
  - `test/unit/local-pdf-store.test.js`
  - `test/unit/local-pdf-handler.test.js`
  - `test/unit/launch-files.test.js`
  - `test/unit/load-site-inventory.test.js`
- **Modified:**
  - `src/main/main.js`
  - `src/main/app-lifecycle.js`
  - `src/main/register-tab-ipc.js`
  - `src/main/tab-create-validate.js`
  - `src/main/guest-wiring.js`
  - `src/main/move-tab-payload.js`
  - `src/main/chrome-recovery.js`
  - `src/main/session-runtime.js`
  - `src/shared/display-url.js`, only if the helper lives there
  - `src/main/site-cookies.js`, only if needed
  - `CLAUDE.md`
- **Modified tests:** the existing suites for:
  - the validator;
  - the adopt payload;
  - recovery;
  - guest-wiring;
  - the app-lifecycle intake;
  - register-tab-ipc;
  - session-runtime;
  - the snapshot, closed-tab and history-recorder.

## Citation Audit

Checked on 2026-12-17 against `flight/02-local-pdf-viewer` (`c8e8356` plus Leg 1's staged files). All ✓, against the FD's reads and the design reviewer's:
- `register-tab-ipc.js`: 232, 237, 291, 301, 333, 385, 394, 571-581, 1240-1258;
- `guest-wiring.js`: 649-653, 827, 878, 929, 975, 990;
- `move-tab-payload.js`: 84-90;
- `chrome-recovery.js`: 175-188;
- `session-runtime.js`: 86, 149-154, 172, 200;
- `inherit-container.js`: 18-20;
- `app-lifecycle.js`: 217-280;
- `tab-create-validate.js`: 56;
- `media-proxy-tokens.js`: 59.

Approximate (`~`): `app-lifecycle.js:~407-421`, `media-proxy-handler.js:~79`, `history-recorder.js:~112-128`.

**Design review** (Developer, Sonnet, 2026-12-17): approve with changes. Applied:
- the per-call window dep (AC 5);
- privacy at its real sites, with the chrome rows moved to Leg 3 under the "Local file" ruling (AC 7);
- per-platform absolute paths, control characters, no trimming (AC 4);
- the stream and fd closing (AC 3);
- the exact-address revoke and the session-keyed residual (AC 6);
- the real load-site list, including `navigationHistory.restore` (AC 11);
- the main-side backstops (AC 9);
- the main/chrome split.
