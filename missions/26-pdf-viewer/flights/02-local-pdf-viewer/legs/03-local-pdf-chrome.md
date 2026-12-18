# Leg: local-pdf-chrome

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

The chrome half of opening a local PDF. After this leg a `.pdf` handed over by the OS really opens: the chrome receives Leg 2's `open-local-pdfs` push and creates each tab through the `tab-create` `localPdf` contract. The tab then behaves correctly in every chrome surface that reads its address:
- the address bar (full path; Enter on the unchanged path does nothing);
- the security chip;
- the privacy panel ("Local file");
- the bookmark star;
- suggestions;
- the tab context menu (no Duplicate);
- moves and recovery.

Two main-side follow-ups from Leg 2's live check are closed here:
- a token address is never shown, even after Back to a revoked one;
- a `.pdf`-named non-PDF is refused at intake. This is the mission criterion: "a local file that is not a PDF is refused at every entry point".

This leg also writes the `local-pdf` behavior spec, README and `docs/dev-testing.md`, and runs the full live smoke.

## Context

- **Leg 2 is landed and staged, not committed.** Its seam:
  - `open-local-pdfs { files: [{ handle, displayPath, fileName }] }`, pushed owner-routed and boot-gated;
  - `tab-create` with `{ localPdf: { handle }, partition: <fresh burner:<n>>, trusted: false }`, no `url`, and `restoreHistory` absent or `null`;
  - `tab-did-navigate` carries `localPdf: { displayPath } | null`;
  - the adopt payloads (move, recovery) carry `localPdf` when present;
  - `tab-security` is `none` for a local-PDF entry;
  - `tab-history-snapshot` answers `null` for one;
  - privacy `firstParty` is `''`.

  Read Leg 2's flight-log entry for the exact field names. The code is the truth: `src/main/tab-entry-url.js`, `app-lifecycle.js`, `tab-create-validate.js`, `guest-wiring.js`.
- **Leg 2 anomalies** (flight log, Anomalies):
  - (a) Back to a revoked token address pushes `goldfinch-file://<dead token>/…` to the chrome, and `tab-security` reads `insecure`.
  - (b) `fake.pdf` passes intake on its extension and opens an empty tab (the 404).
- **FD rulings:**
  - the privacy panel's Connection row reads **"Local file"**, and there is no "Active on" row (Leg 2 design review);
  - a fresh burner per file (DD2);
  - Enter on the unchanged path is a no-op (DD3).
- **Hard budgets:**
  - `src/renderer/renderer.js` is 1447 lines with a budget of 1448 (`test/helpers/renderer-line-budget.js`, counted as `split(/\r?\n/).length`). The leg must not raise it. A Prettier re-wrap that drops a line also changes the pinned count, so run `format:check` and the budget test together.
  - The evaluate seam stays at 41.
  - No new IPC channel row: the chrome uses the existing `tab-create` invoke and a new main→chrome listener.

## Inputs

- **Main (this leg's two main-side changes):**
  - `src/main/launch-files.js:111-129` `admitLaunchFile`;
  - `src/main/tab-entry-url.js` `chromeAddressFor`;
  - `src/main/guest-wiring.js` (the `did-navigate` push and `tab-security` at `~:975`);
  - `src/main/local-pdf-store.js`.
- **Preload:** `src/preload/chrome-preload.js:226` (`onOpenExternalUrls`), `:362` (`onTabDidNavigate`, a plain `ipcRenderer.on`, so several listeners can subscribe); `src/renderer/renderer-globals.d.ts:275`.
- **Renderer root:** `src/renderer/renderer.js`:
  - `:1117-1120` `createExternalUrlsController({ onOpenExternalUrls: (cb) => window.goldfinch.onOpenExternalUrls(cb), createTab })`;
  - `:1126-1135` the `onTabDidNavigate` handler (writes `tab.url`, the address value, the chip, the star);
  - `:~1352` `externalUrls.releaseBoot()`.
- **Controllers:**
  - `src/renderer/chrome/external-urls-controller.js` (barrier; `createTab(url, null[, { background: true }])` loop);
  - `src/renderer/chrome/tab-controller.js:341-380` (`createTab`: the gate at `:352`, jar choice, `buildStripRecord`), `:1171-1200` (`onAdoptTab`, which builds the strip record from `payload.url`/`container`/`trusted`), and the `tab.url` reads at `~:245` and `~:815`;
  - `src/renderer/chrome/navigation-controller.js:140-145` (`navigate()`) and `:299` (`shouldQuery`).
- **Surfaces that read `tab.url`:**
  - `src/renderer/chrome/privacy-controller.js:380-388` (`currentSite()`) and `:528-535` (the Connection row: `secure = internal || /^https:/i.test(tab.url)`; `'Not secure — HTTP'`);
  - `src/renderer/chrome/shields-section.js:235` ("Active on");
  - `src/renderer/chrome/bookmarks-client.js:162` (the star is already inert on `tab.container.burner`);
  - `src/renderer/chrome/site-security-controller.js` and `src/shared/site-security.js` (the chip from the pushed state);
  - `src/shared/tab-context-model.js:47,103` (`tab:duplicate` always present);
  - `src/renderer/chrome/overlay-dispatch.js:304`.
- **Spec format:** `.flightops/ARTIFACTS.md` → *Behavior Test — Spec*; exemplar `tests/behavior/web-compat-pdf.md`. Fixtures: `tests/behavior/fixtures/local-pdf/make-fixtures.mjs`.

## Outputs

- **Main:**
  - `launch-files.js`: the intake magic check;
  - `tab-entry-url.js`, `guest-wiring.js`, `local-pdf-store.js`: no token is ever displayed, and the security state for any `goldfinch-file:` commit;
  - tests for both.
- **Preload:** `onOpenLocalPdfs(cb)` plus its `renderer-globals.d.ts` entry.
- **Chrome:**
  - `external-urls-controller.js` (local PDFs);
  - `tab-controller.js` (`createTab` `localPdf` branch, adopt flag, the flag kept current from `tab-did-navigate` by the controller's own listener);
  - `navigation-controller.js` (Enter guard);
  - `privacy-controller.js` ("Local file");
  - `tab-context-model.js` (no Duplicate);
  - `renderer.js` (net zero lines or fewer).
- **Spec and docs:** `tests/behavior/local-pdf.md`, `README.md`, `docs/dev-testing.md`, and CLAUDE.md lines where a rule changed.

## Acceptance Criteria

1. **Intake refuses a non-PDF** (`launch-files.js` `admitLaunchFile`). The extension and `statSync`/`isFile` checks already exist (`:111-129`), and a FIFO is already refused by `isFile()`. After them:
   - read the first 5 bytes (`openSync` / `readSync` at position 0 / `closeSync` in a `finally`, opened non-blocking as Leg 2's handler does);
   - refuse anything that is not `%PDF-`, and refuse a read error.

   `fake.pdf` and a zero-byte `.pdf` produce no push and no tab. The handler's serve-time check stays; a file replaced after intake still 404s. Unit-tested with Leg 1's fixtures. The non-blocking open is tested with a FIFO swapped in AFTER the `isFile` check (an injected `fs` whose `statSync` reports a file), proving the read does not hang.

2. **A token is never displayed.**
   - **Where the record lives: on the entry, not the store.** `chromeAddressFor(entry, url)` sees only the entry, and Leg 2 clears `entry.localPdf` when the tab leaves the address (`guest-wiring.js:911-917`). So the create (`register-tab-ipc.js:~366-370`) also records `entry.localPdfSeen`, a `Map` from lowercase token host to display path. It is never cleared and dies with the entry. The store's `resolve`/`revoke` semantics and revocation are unchanged.
   - **Main.** `chromeAddressFor` parses ANY `goldfinch-file:` URL:
     - if the host is in `entry.localPdfSeen`, it returns that display path (cleaned and capped as today);
     - otherwise it returns the fixed string `goldfinch-file:`, with no host.

     An unparsable URL gets the fixed string too.
   - **Every push site** goes through it: `guest-wiring.js:~960` (`tab-did-navigate`), `:~1029` (in-page), `:~787` and `register-tab-ipc.js:~127` (failure), `:~852` and `register-tab-ipc.js:~133` (crash), and `move-tab-payload.js:~94` (adopt). The source-scan pin lists these sites explicitly.
   - **Flag after Back (FD ruling 2026-12-18).** A `did-navigate` whose committed host is in `entry.localPdfSeen` restores `entry.localPdf = { displayPath, fileName }` (no live token) and carries `localPdf: { displayPath }`. This replaces Leg 2's `wasLocalPdf` gate at `guest-wiring.js:955-961`. So after Back to a revoked address the chrome keeps its flag: the path shows, Enter is a no-op over the 404, and Duplicate stays hidden. Revocation is untouched: the token stays dead, and `isSameLocalPdfAddress`-based revoke keys on the LIVE token only.
   - **Failure and crash records (cycle 2).** `failureForEntry` and `crashForEntry` (`tab-entry-url.js:87-106`) are gated on `entry.localPdf` today, so a load failure or crash on a seen-but-revoked address would reach `failureForChrome`/`crashForChrome` with the raw token. Change both guards to "`entry.localPdf` OR the record's URL has scheme `goldfinch-file:`", delegating to `chromeAddressFor`. Pin both in the source scan, with a unit test for each on a revoked address.
   - **`did-navigate` order (cycle 2).** The restore runs AFTER Leg 2's leave check (`guest-wiring.js:911-917`). Otherwise a restored, token-less flag fails `isSameLocalPdfAddress` and is cleared again. The leave check calls `revoke` only when `entry.localPdf.token` is a string; no implicit reliance on the store's non-string refusal. Seen-host matching uses the parsed, lowercased host of the commit address. The flag is pushed when the entry was local OR `localPdfSeen` is non-empty, so `localPdf: null` still goes out on the way to a web address.
   - **The 404 document's title (low).** `tab-title` (`guest-wiring.js:~1041`) forwards `page-title-updated`. For a local-PDF entry, a title containing a seen token host is replaced with the file name. Unit-tested, and read after Back in the live smoke.
   - **Security state.** `tab-security` is `none` for ANY `goldfinch-file:` commit, the 404 document included (`guest-wiring.js:~1001`).
   - **Privacy.** `session-runtime.js:~150-189` already suppresses on the scheme prefix. Re-check it with the restored flag; no change is expected.
   - **Tests.** Unit tests cover:
     - live, revoked-own and foreign/unknown tokens;
     - an unparsable URL;
     - the restored flag after Back;
     - the source-scan check that no push site sends `goldfinch-file://<hex>` raw (Leg 2's display pin, extended).

3. **Preload.** `onOpenLocalPdfs(cb)` is an `ipcRenderer.on('open-local-pdfs', …)` handing over `payload && payload.files`, plus its `renderer-globals.d.ts` entry. This is a main→chrome listener, so it is not an IPC table row; confirm `preload-channel-literals` / ipc-gate tests stay green.

4. **Controller.**
   - **Bridge wiring.** `external-urls-controller.js` takes `bridge` (the `window.goldfinch` object) in place of `onOpenExternalUrls`, and subscribes to `bridge.onOpenExternalUrls` and `bridge.onOpenLocalPdfs`. Both are held behind the same boot barrier.
   - **Validation.** Each local-PDF entry is validated: a plain object whose `handle`, `displayPath` and `fileName` are strings; anything else is dropped.
   - **Payload.** The listener requires `Array.isArray(files)`, as `external-urls-controller.js` does for URLs.
   - **Opening.** It calls `createTab(null, null, { localPdf: { handle, displayPath, fileName }, background: <all but the last of THIS push> })`. Each push gets one `barrier.then`, preserving per-push order, and background flags are computed per push, never across URLs and files together. A synchronous refusal (`createTab` returns `null`) is logged as a count and skipped. An asynchronous refusal (stale handle) is handled in `createTab` (AC 5).
   - **`renderer.js`.** The construction call at `:1117-1120` is an expanded object whose first key follows a newline. Prettier keeps it expanded, so `bridge: window.goldfinch,` stays four lines. Check with `seam-contract.test.js` after `npm run format`.
   - Unit tests use a fake bridge: barrier ordering, URLs and files mixed, malformed entries dropped, background flags per push.

5. **`createTab` `localPdf` branch** (`tab-controller.js`). When `opts.localPdf` is present, the branch, BEFORE the URL gate at `:352`:
   - requires `url === null` and `trusted === false`;
   - mints a fresh burner with `jarsClient.makeBurner()`, ignoring any container;
   - builds the strip record with `url = displayPath`, title `fileName`, and `tab.localPdf = { displayPath }`;
   - invokes `tab-create` with `{ localPdf: { handle }, partition: burner.partition, trusted: false }` and no `url`.

   **A refused create (NEW code).** Today `createTab`'s `.then((wcId) => onViewCreated(tab, wcId))` (`tab-controller.js:~432-445`) has no null branch: a `null` reply leaves a live, already-activated strip record with `wcId: null`. Add the check in `createTab`'s `.then` for the `localPdf` path only, BEFORE `onViewCreated`; `attachView` is unchanged. Without it, `onViewCreated`'s closed-in-flight branch would send `tabClose(null)`. When the reply is not a number:
   - if the tab is still in the strip, call the existing `closeTab(tab.id)` (`tab-controller.js:882-921`). It already skips `tabClose` for `wcId == null` (`:896`), removes the button and record, activates the neighbour, and opens a new tab if the strip would be empty;
   - if the tab was already closed, do nothing;
   - log a count, never the path.

   Other create paths keep today's behavior; record in the flight log that they never receive `null` from the chrome's own calls. Unit-tested with the invoke resolving `null`: record gone, neighbour active, no `tabClose` sent.

   **Closed while the create is in flight.** The existing `onViewCreated` branch closes the new view through `tabClose`. The handle was consumed and the token dies with the webContents (`forgetWc`, `guest-wiring.js:~665`). Assert it in a test.

   **Every other path is unchanged.** A `null` URL without `localPdf` is still refused, and a `localPdf` with a URL or `trusted: true` is refused. Unit-tested.

6. **The flag stays current.**
   - **Navigation.** `tab-controller.js` registers its OWN `window.goldfinch.onTabDidNavigate` listener (no `renderer.js` line). It sets `tab.localPdf` from the payload: `{ displayPath }`, or deleted for `null`.
   - **Adopt.** The adopt branch (`:1171`) sets `tab.localPdf` from `payload.localPdf` when it is a plain object with a string `displayPath`.
   - Unit-tested: create, navigate away, navigate back (own revoked token), move (adopt), and recovery re-adopt.

7. **Enter guard** (`navigation-controller.js` `navigate()`). Right after `if (s === '') return;` and BEFORE `toUrl`: if the active tab has `tab.localPdf` and the input equals `tab.localPdf.displayPath`, return. Unit tests cover:
   - a POSIX path;
   - a path with a space;
   - a Windows path;
   - an edit reverted to the same text (no-op);
   - an edited value (navigates normally);
   - a tab without the flag whose address equals a path (unchanged behavior).

8. **Surfaces.**
   - **Privacy panel** (`privacy-controller.js`):
     - The Connection row (`:529-535`) reads `Local file` for `tab.localPdf`. `pSection` today takes `'ok'`/`'bad'`: first check `pSection` and the CSS for an existing neutral (no-class) variant. Use it, or pass no class, and record which in the flight log. Neither `ok` nor `bad` is applied.
     - `currentSite()` (`:380-388`) answers `''` for `tab.localPdf` by an explicit guard, before its `new URL(tab.url)`. Today a path throws, and `C:\x.pdf` parses as scheme `c:`, so the empty answer is accidental. With `''`, "Active on" hides (`shields-section.js:235` `setHidden(pauseRow, !site)`); pin that through the live render path.
     - `:165` sends `url: tab.url` to `privacyClearStorage`. Read it and record what a path does there. Guard it only if it would act on something.
     - The Cookies card shows its existing "no site" state.
     - Unit-tested on the controller's fake-DOM pattern.
   - **Tab context menu** (`tab-context-model.js`): no `tab:duplicate` for a `localPdf` tab. The model takes `isLocalPdf = false` in its destructured input, so the existing deep-equals stand. Edit the header comment ("ALWAYS present", `:47`). Thread the input at `tab-context-controller.js:~85` and `audit-hooks.js:~186`. Unit-tested, and the existing model tests stay green.
   - **Bookmark star:** inert, because the tab is a burner (`bookmarks-client.js:162`). Assert it in a test; no code change expected.
   - **Suggestions:** `shouldQuery` never queries for a burner. Assert it for a local-PDF tab.
   - **Security chip:** renders `none` (the pushed state). Assert it.
   - **`tab.url` reads**: the drag payload (`tab-controller.js:~245`) and the tear-off (`:~815`) send the path as `url`. Main re-derives the address from the entry (`chromeAddressFor`), so this is harmless; confirm it and record it in the flight log. `:~970` writes the path to the address bar, as intended. `new URL(tab.url…)` appears only at `privacy-controller.js:384` in `src/renderer` (reviewer grep).
   - **Tab tooltip:** shows the path, which is accepted.

9. **Behavior spec** `tests/behavior/local-pdf.md`, written to the ARTIFACTS.md format.
   - **Apparatus** (flight DD11): a dev launch with admin and dev-mint, `connectAutomation()` env-key scripts, NEVER the registered MCP servers. Downloads are isolated, and the fixtures come from `make-fixtures.mjs` into scratch. Intake is driven by `node scripts/dev-launch.mjs <abs path>` with the same env.
   - **Steps:**
     1. `real.pdf` opens a new burner tab, with the viewer rendered (capture), the address bar showing the path, the chip `none`, and the privacy panel opened, its Connection row reading "Local file" and no "Active on" row;
     2. the same file again gives a second tab and a second burner (the census shows distinct burner `jarId`s; `tabs.js:~57` exposes `jarId`, not the partition);
     3. `with space.pdf` and `naïve-ü.pdf` open;
     4. `fake.pdf`, `report.txt`, `folder.pdf` and `dangling.pdf` give no tab (the census count is unchanged);
     5. an http fixture page cannot navigate to, iframe, `fetch` or `img`-load a live token address. The spec learns the token by an admin `evaluate` of `location.href` in the PDF tab, which no page can do. Expected: the navigation is refused (the page stays), the iframe and `img` fail to load, and `fetch` rejects;
     6. Enter on the unchanged path, driven by `pressKey` with the address bar focused (never a direct `navigate()` call), leaves the tab on the PDF;
     7. viewer Save is `[by-eye]` (out-of-process frame), so `downloadsList` is read after an operator click, or the step is marked HAT;
     8. navigate away, then Back: the address bar (chrome `evaluate` of `#address`'s value) still shows the path, never a token, and the page is the 404; Enter by `pressKey` then does nothing;
     9. close the tab, quit and relaunch: it is not restored;
     10. a persistent jar's history is unchanged.
   - **Step 1's privacy panel** is opened by its real toolbar button (a `click`), then read by a chrome `evaluate`/`readDom` of the panel DOM. The spec names the Connection row's and the "Active on" row's selectors.
   - **A move step** is driven by a chrome `evaluate` of the real `window.goldfinch.tabTearOff` call; no automation op moves a tab. The right-click "Move to new window" path is `[by-eye]` (the tab-context sheet is unobservable).
   - **Every step's Expected Result** is checkable on the real surface named (capture, census, the privacy panel's DOM), with no substitute calls into main.

10. **Docs.**
    - **README:** opening a PDF from the system; it opens in a throwaway tab and nothing is kept; Back after leaving shows "not found".
    - **`docs/dev-testing.md`:** the intake recipe.
    - **`CLAUDE.md`:** the chrome rules (the `localPdf` tab flag, the Enter guard, "Local file", no Duplicate, and that no token is ever displayed).

11. **Live smoke.** This is the project rule: exercise every existing apparatus primitive against the new state. In a dev launch (admin and dev-mint, isolated downloads), open `real.pdf` via `second-instance` with no stand-in hooks. Against the local-PDF tab, record what each of these returns:
    - `enumerateTabs` / `enumerateWindows` (address, partition, keyboard focus);
    - `captureScreenshot` and `captureWindow`;
    - `readDom`, `readAxTree` and `evaluate` (`location.href` is the token URL, which is accepted);
    - `scroll`;
    - `findInPage`;
    - `reload` (still the PDF);
    - a chrome `evaluate` of the address value and Enter (no navigation);
    - move to a new window (chrome `evaluate` of `tabTearOff`; the flag survives; Enter by `pressKey` is still a no-op);
    - `goBack` after a navigation away (the path is shown, the page is the 404);
    - `downloadsList`.

    Record the results in the flight log. Stop only the processes you started.

12. **Gates on the staged tree** (`git add` first): `timeout 600 npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` all pass. `renderer.js` is at or under budget, and the seam is at 41.

## Verification Steps

- Unit: run `timeout 600 npm test`, and name the new or extended suites in the flight log.
- Run `node --test test/unit/seam-contract.test.js` after `npm run format`.
- Live smoke per AC 11.
- Confirm `git status --short` shows only the files listed in Outputs, plus Leg 1–2 staged files and the flight artifacts.

## Implementation Guidance

1. **Main first:** the intake magic check (AC 1) and token-free display (AC 2), with tests.
2. **Preload and controller**, then `createTab`, the flag listener and adopt, then the Enter guard and the surfaces.
3. **`renderer.js` last.** It is the one-line construction change; check the budget right after.
4. **Spec and docs.**
5. **Live smoke** in the scratch dir `<session-scratch>/f2l3`. In committed files write scratch paths as `<session-scratch>/…`; `path-hygiene.test.js` scans staged files.

## Edge Cases

- **A push arrives before boot**: held behind the barrier, then opened after session restore.
- **A handle refused** (stale, other window): `createTab` gets `null` and removes the strip record; nothing else happens.
- **Many files at once**: all but the last open in the background.
- **A local-PDF tab moved to a window that later closes**: the token dies with the webContents at destroy.
- **The operator edits the path and presses Enter**: normal burner navigation. The token is revoked, the flag is cleared and the strip shows the new address.
- **Back to the revoked address, then forward again**: normal history. The flag follows each push.
- **Chrome recovery**: the re-adopted tabs keep the flag. An adopt or recovery payload whose `localPdf` is missing or malformed leaves the flag off (unit-tested).
- **A local-PDF tab closed while `tab-create` is in flight**: the existing branch closes the view, and the token dies with it (AC 5).
- **A stale handle** (window closed and reopened, or a handle taken twice): the create resolves `null`, and the strip record is removed (AC 5).

## Files Affected

- **Main:** `src/main/launch-files.js`, `src/main/tab-entry-url.js`, `src/main/guest-wiring.js`, `src/main/register-tab-ipc.js` (`localPdfSeen` at create), `src/main/move-tab-payload.js` only if its call needs the entry change, and their tests. `local-pdf-store.js` is unchanged.
- **Preload:** `src/preload/chrome-preload.js`, `src/renderer/renderer-globals.d.ts`.
- **Chrome:**
  - `src/renderer/chrome/external-urls-controller.js`
  - `src/renderer/chrome/tab-controller.js`
  - `src/renderer/chrome/navigation-controller.js`
  - `src/renderer/chrome/privacy-controller.js`
  - `src/shared/tab-context-model.js`
  - `src/renderer/chrome/tab-context-controller.js`, `audit-hooks.js` (thread `isLocalPdf`)
  - `src/renderer/renderer.js` (one line)
  - their tests
- **Spec and docs:** `tests/behavior/local-pdf.md`, `README.md`, `docs/dev-testing.md`, `CLAUDE.md`.

## Citation Audit

Checked on 2026-12-17 against the working tree (Leg 2 staged):
- `launch-files.js:111-129` ✓
- `chrome-preload.js:226,362` ✓
- `renderer.js:1117-1120,1126-1135` ✓; 1447 lines ✓
- `tab-controller.js:341,352,1171` ✓
- `navigation-controller.js:140-145,299` ✓
- `privacy-controller.js:380,529,534` ✓
- `shields-section.js:235` ✓
- `bookmarks-client.js:162` ✓
- `tab-context-model.js:47,103` ✓
- `overlay-dispatch.js:304` ✓
- `tab-controller.js:~245,~815` are from the Leg 2 design review, approximate.

**Design review** (Developer, Sonnet, 2026-12-18): approve with changes. Applied:
- AC 5's null reply is new code (`onViewCreated` has no null branch; FD-verified at `tab-controller.js:432-445`);
- AC 2's record lives on the entry (`localPdfSeen`), and the flag is restored after Back (FD ruling);
- the push sites are named;
- the spec's census field is `jarId`;
- the token and the move are driven by named means, and Enter by `pressKey`;
- the privacy panel's neutral class, `currentSite` guard and `:165` read;
- the context-model threading;
- the renderer budget is confirmed line-neutral;
- AC 1's FIFO test is targeted.

Approximate (`~`) lines are the reviewer's reads on the Leg 2 working tree.

**Design review cycle 2** (Developer, Sonnet, 2026-12-18): approve with changes. Applied:
- the failure and crash guards (high; FD-verified at `tab-entry-url.js:87-106`);
- the `did-navigate` restore order and the explicit revoke guard (high);
- AC 5 reuses `closeTab` (FD-verified at `:896`), with the check before `onViewCreated`;
- the 404 title (low).

Leg 3 → ready.

