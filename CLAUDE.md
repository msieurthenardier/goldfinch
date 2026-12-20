# CLAUDE.md

Goldfinch — an Electron desktop browser with a media panel (scan/play/download page media) and a privacy panel (Shields + cookie-jar identities).

## Commands

- `npm start` — run the app
- `npm run dev:automation` — canonical dev launch (`scripts/dev-launch.mjs`); dev-only, profile-isolated. `GOLDFINCH_AUTOMATION_ADMIN=1` adds admin-tier MCP ops. **Two consumer models, don't conflate**: script harnesses add `GOLDFINCH_AUTOMATION_DEV_MINT=1` per launch (prints one `AUTOMATION_DEV_MINT {…}` line); MCP clients with a standing token in a static config mint ONCE, then relaunch WITHOUT `DEV_MINT` — every re-mint **replaces** the stored key hash, so a stale static config 401s. **Operator standing preference**: behavior tests and live smokes run in Goldfinch dev mode (`dev:automation` + `DEV_MINT`, `connectAutomation()` env-key scripts) — never the registered `goldfinch-dev` MCP server. Recipes: `docs/dev-testing.md`; `docs/mcp-automation.md`.
- `npm run dist` — build installers (electron-builder); `npm run pack` for unpacked
- `npm test` — `node --test` over `test/unit/*.test.js` (top-level files only, not recursive; pure security/privacy helpers). For real-environment / UI behavior, drive the running app over the MCP automation surface (`npm run dev:automation`); behavior specs live in `tests/behavior/`.
- `npm run lint` — ESLint, flat config (`eslint.config.mjs`)
- `npm run format` — `prettier --write .` over the whole tree (`.prettierrc`); run before committing
- `npm run format:check` — `prettier --check .`; the CI gate
- `git config blame.ignoreRevsFile .git-blame-ignore-revs` — one-time local setup so `git blame` skips reformat commits
- `npm run typecheck` — `tsc --noEmit -p jsconfig.json` (all `// @ts-check` files)
- `npm run tls-posture` — probe of the negotiated TLS key exchange; exit 0 all ML-KEM hybrid, 1 classical, 2 fetch failed. Needs network; NOT part of `npm test`. `docs/post-quantum.md`.
- `npm run a11y` — axe-core audit against the RUNNING app over the MCP surface; verify-only, not CI; only NEW findings against the `ACCEPTED` allowlist fail. `docs/dev-testing.md` → *a11y audit*.

## Architecture

Three processes; understand the boundary before editing. Mechanism detail for every section below: `docs/architecture.md`.

- **Main** (`src/main/`): `main.js` is the composition root, not the behavior owner. `window-factory.js` builds windows and owns close teardown; `window-registry.js` owns records `{win, chromeView, tabViews, activeTabWcId}`; `register-{tab,overlay,download,settings,browser}-ipc.js` own channel families; `app-lifecycle.js` owns ready/restore/quit; `session-runtime.js` owns web-session policy; `vault/vault-wiring.js` owns the lazy vault store and its lock fan-out; `internal-ipc.js` is the origin-checked bridge for trusted `goldfinch://` pages. The quit lock and power lock read the vault through `peekVaultStore()` / `peekVaultHuman()` and **never construct** the store.
  - **Main↔chrome routing has three classes — classify any new send/handler site first**: (1) sender-resolved inbound (`registry.getWindowForChrome(event.sender)` / `getWindowForGuest(event.sender.id)`); (2) broadcast fan-out (`src/main/broadcasts.js`: `broadcastToChromeAndInternal`, `broadcastToChromes`); (3) per-tab owner-routed pushes, resolved at EVENT TIME via `getChromeForTab(wcId)`. Never fan out a per-tab push or use a focused-window accessor; `getChromeContents()` is last-focused only.
  - **Every main-process IPC channel is registered through a named caller class** (`ipc-gate.js`, built once in `main.js`). A page in a tab may hold the guest preload's IPC object, so **no preload-side measure is a boundary — the main-side caller class is**. Classes (`CHANNEL_CLASS` in `ipc-channel-table.js`, one row per channel): `gate.chrome`, `gate.owningChrome`, `gate.chromeOrInternal`, `gate.tabGuest` (the sender's own MAIN frame, compared by frame-tree node id in a `try`; switches `popups`/`internalTabs`/`activeOnly` stated at the call site, default off), `gate.sheet` (sender is the window's sheet AND the menu type is in the channel's `SHEET_MENU_TYPES` row), `gate.find`, `gate.savePrompt`, `gate.findOrOwningChrome`; `registerInternalHandler` is the `internal` class. Invoke forms state their refusal explicitly; a channel not in the table, or under another class, throws at boot. `ipc-gate-invariant.test.js` fails on ANY raw `ipcMain.handle`/`.on` (exception list pinned at 0), a non-literal channel, table/scan drift, or a sheet/tab-guest registration that differs from its row.
  - **Close order** (`window-factory.js`, at `close`): find overlay → tear-off overlay → sheet → closed-tab capture/session snapshot → per-tab side effects + **explicit guest destroy** (Electron never auto-destroys an attached view's webContents). `closed` removes the record.
  - **⚠️ Never read `win.*` inside `closed`-or-later handlers** — capture inputs (`const winId = win.id`) at create time. A destroyed-`BaseWindow` access throws, and an uncaught throw in the native `closed` emission permanently wedges the Wayland close path with no error output (`window-closed-invariant.test.js`: no raw `.on('closed'` in `src/main/**`).
- **Preloads** (`src/preload/`): `chrome-preload.js` exposes `window.goldfinch.*`. `webview-preload.js` runs in every web page's **main world** and drives an **isolated world** for vault-capture reads immune to page accessor spoofing. `internal-preload.js` is context-isolated, exposes `window.goldfinchInternal` behind an `INTERNAL_ORIGINS` check (defense in depth; main-side `registerInternalHandler` is authoritative). Keep the three separate.
- **Renderer** (`src/renderer/`): `renderer.js` is the chrome boot root; `chrome/*-controller.js` own behavior; `chrome/overlay-dispatch.js` owns the generic sheet-activation switch. Tabs are addressed by `wcId`. Menus/dialogs render from the main-owned **menu-overlay sheet**, not chrome DOM.

Cross-cutting facts:
- **Shields apply to every jar via `session-runtime.js`'s `onSessionCreated`** (each container/burner/default tab is a session partition); one `webRequest` listener per event per session shared by recording and enforcement.
- **Third-party cookie isolation is native, not header-stripping**: Chromium's `ForceThirdPartyCookieBlockingEnabled`, decided BEFORE `app.ready` (`shields-startup.js`, `third-party-cookies.js` `decideStartup`), **process-wide and restart-to-apply**; `isolateEffective` is a **process constant** that can differ from `shields.get()` until restart. The ONE `appendSwitch('enable-features'` in `src/main/**` is pinned by `third-party-cookie-startup-order.test.js`. `onHeadersReceived` does not touch cookies.
- **The privacy panel's Cookies card is site-scoped**: `privacy-cookies` and `privacy-clear-cookies` share ONE main-side predicate (`src/main/site-cookies.js` `siteOf`/`isSiteCookie`); the site comes from `wc.getURL()` in main (a payload `url` is ignored), and the clear takes `{ webContentsId, scope: 'site', site }`, removing nothing unless `site` equals the tab's current site.
- **Restart-to-apply UX**: `src/shared/shields-isolation-model.js` (pure; `effectiveAfterRestart` drift-guarded against `decideStartup`) drives BOTH the privacy panel and `goldfinch://settings`. The panel's Shields section is a **persistent node** (`chrome/shields-section.js`, **patched in place, never rebuilt**). **Restart now** is sender-validated and main-side business-gated, takes no args, and has no MCP op.
- **Permissions are positive-allowlist on web sessions and deny-all on the internal session** (`session-runtime.js`): Electron GRANTS when no handler is installed, so the internal branch installs request and check handlers that answer `false` for everything; `window-management` is NOT in `ALLOWED_PERMISSIONS`. An internal page that needs a permission needs a design decision, not an allowlist entry.
- **Web guests run `contextIsolation:false`** (farbling needs the preload in the page main world) with `nodeIntegration` off, `sandbox:true` and `autoplayPolicy: 'document-user-activation-required'`; web sessions send Electron's default UA minus ONLY the `goldfinch/<ver>` token (`user-agent.js` `stripAppToken`, the one `setUserAgent` site) — never strip the `Electron/` token or spoof a plain-Chrome UA. Internal views are context-isolated + sandboxed. Farble config is read at page load — toggling needs a reload. Guest-preload sends are string-literal channels (hardening only); the boundary is the main-side `tab-guest` class: a web tab's MAIN frame, popups admitted only for `shields-farble` / `vault-eligible` / `guest-window-close`, the active tab only for `guest-tab-boundary`. `guest-privacy-fp` forwards only a validated object (`src/shared/privacy-fp.js`).
- Persisted state: `userData/app.db` (see App database). The **session snapshot is written continuously (debounced)** by `session-snapshot-scheduler.js`; `before-quit` flushes the timer first so nothing fires after `appDb.close()`. The **vault** is a separate substrate (`userData/vaults/`).
- **⚠️ `WebContentsView` native-surface gotcha — "DOM correct ≠ render correct."** A guest view is an out-of-process native surface: bounds/visibility changes can mis-render composited pixels while every `getComputedStyle`/`getBoundingClientRect` looks right. A guest bounds change is a discrete `setBounds` STEP, not animatable. **INVARIANT: never animate chrome layout that resizes/repositions the guest slot; animate only things that float OVER the guest (find bar, sheet), or make the layout change instant.** The acceptance signal is a human watching the surface in motion.
- **Main focuses the chrome view before it hands the keyboard to the chrome** (the main-side corollary of focus-then-send: `guest-tab-boundary`, `reclaim-chrome-focus.js`).

## Patterns

### `src/shared/` ESM modules

Real ESM with explicit `.js` extensions, loaded via `<script type="module">`; unit tests `require()` the same file (Node ≥22), so tests run shipped code.

- **Two specifier shapes, by consumer.** `file://` chrome imports disk-relative; internal `goldfinch://` pages import **flat** specifiers (`./safe-color.js`) because `internal-page-map.js` is an exact-match map.
- **CJS-by-design quartet + eslint parse guard.** `automation-dev.js` and `internal-page.js` are preload-reachable (no `require(esm)`) and MUST stay CJS; `dev-profile.js` and `guest-forward-allowlist.js` stay CJS by ruling. `eslint.config.mjs` binds all four to `commonjs`; the later `src/shared/**` block's `ignores` entry for them is **LOAD-BEARING**.
- **Renderer evaluate-seam closed-set rule.** Controller code stays module-scoped; `renderer.js`'s tail republishes exactly the approved set with `Object.assign(globalThis, {…})`. The set is **41 entries** (`SEAM_COUNT`, `test/unit/seam-contract.test.js`); it changes only by FD ruling, updating the test constant and this line together.
- **Defer/module pin.** Every classic `<script>` on a page that also loads a module script must carry `defer` (`menu-overlay.html`'s `menu-controller.js` is the one carve-out).
- **New-shared-module checklist**: module script tag only; internal-page consumers need an exact `internal-page-map.js` route; a new `src/renderer/pages/*.js` controller also needs its own entry in `eslint.config.mjs`'s explicit module-`sourceType` file list (only `chrome/**` is a glob); evaluate-reachable entry points go through the seam; a new contextBridge method needs its `renderer-globals.d.ts` entry.
- **Page controllers take `src/shared/` pure functions as injected deps** (`vault-filter-controller.js`) so unit tests run them against a mock DOM.
- **Test conventions** (exemplars in `docs/architecture.md`): source-text pins use wrap-insensitive regex targets with `assertMutated`; MockTimers are enabled per test, never file-global.

### Two-point hostile-URL security boundary

`isSafeTabUrl` is enforced at the renderer `createTab` gate (only `http:`/`https:`/`about:blank`) and the main `will-navigate` guard. **NEVER widen it to admit `goldfinch://`.** `tab-create` re-validates its arguments main-side BEFORE choosing `webPreferences` (`tab-create-validate.js`): `trusted` exactly `true`/`false`, a trusted create names an internal page only, an untrusted one an `isSafeTabUrl` URL in a registered jar's partition or a burner by exact shape (`burner:<digits>`) — never `INTERNAL_PARTITION`; a refused create returns `null` and builds no view.

**Credentials never reach the address bar**: `src/shared/display-url.js` `displayUrl` removes `user:pass@` from every URL main pushes to the chrome for display and from what history stores, and ONLY there; navigation, reload, the session snapshot, closed-tab capture, tab moves and Retry use the real address held in main. `tab-navigate` restores the recorded credentialed address (`restoreRecordedCredentials`) ONLY while that tab shows the load-failure panel for that exact display-form address. Displayed addresses are cut to 8,192 UTF-16 units (`addressForChrome`); `failureForChrome` is deliberately NOT cut. Pinned in `display-url.test.js`.

**PDF-viewer carve-out — the ONE relaxation**: `guardNav` stays strict on `will-navigate`/`will-redirect`/`will-frame-navigate`; only the `will-frame-navigate` registration is a wrapper that also allows a **subframe** (`isMainFrame === false`, fail-closed when absent) on a **non-internal** guest whose URL is scheme `chrome-extension:` with host exactly `PDF_VIEWER_EXTENSION_ID` (`guest-wiring.js`). Web guests carry `plugins: true`, internal guests don't. Top-frame `chrome-extension:` stays refused; never widen (matrix in `guest-wiring.test.js`).

**Local PDFs — the `goldfinch-file` scheme (`src/main/local-pdf-*.js`, `launch-files.js`; full reference `docs/local-pdf.md`)**: a PDF the OS hands Goldfinch opens in its own tab through an app scheme, never `file:`. Invariants:
- The scheme is registered in the one `registerSchemesAsPrivileged` call with exactly `{ standard: true, secure: true }` (`local-pdf-wiring-invariant.test.js`). **Never widen `isSafeTabUrl`, and `guardNav` is unchanged**: a page navigating to the scheme is refused as before.
- The address is `goldfinch-file://<token>/<name>`; the **token is 192 bits of LOWERCASE HEX**, minted inside `tab-create`, bound to one webContents and its burner partition (`local-pdf-store.js`; every method rejects a non-string before comparing). **A token is never displayed or recorded**: `tab-entry-url.js` `chromeAddressFor` is the one display site (no raw `addressForChrome`/`failureForChrome`/`crashForChrome` in `src/main/**` outside it); a download is recorded as `goldfinch-file:`.
- A token is suspended on leaving its document and deleted only at the tab's `destroyed`. **The ONE re-arm site** is `local-pdf-tab.js` `rearmFor`, called only from `register-tab-ipc.js` `runNavigateVerb`; `rearm(` appears only there and in the store (source-scan pinned). Nothing a page does re-arms.
- The partition predicate (`partition-in-use.js`, also Retry's `isPartitionLive`) is enforced at the create, the re-arm and the serve: each refuses while another tab or popup shares the partition.
- Intake is split: `filterLaunchFiles` then `admitLaunchFile` (regular file, `.pdf`, `%PDF-`); delivery pushes an opaque per-window handle, never a token or an uncleaned path; the chrome trades a handle for a tab through `tab-create`'s `localPdf: { handle }` branch (`trusted: false`, a fresh burner).
- Drop onto the chrome: the chrome PRELOAD (`chrome-file-drop.js`) sends `{ paths }` on the one literal channel `chrome-drop-files` through the same filter and admit; `preventDefault` on an accepted `Files` drag is defence in depth; **a drop over a web page is the page's**.
- DD8 (`load-site-inventory.test.js`): every `loadURL`/`reload`/`reloadIgnoringCache`/`goBack`/`goForward`/`navigationHistory.restore` site in `src/main/**` is classified `marks` or `exempt: <reason>`; a new one fails until classified.

### Recurring module shapes

- **Electron-free, injected-deps modules** (main-side): live handles passed as arguments, never `require('electron')`, so logic runs under `node --test` with fakes.
- **Drift guard**: a constant/table asserted equal to another module's DERIVED value so a new entry on one side goes red until the other catches up (e.g. `identity-profile.test.js`, `bookmarks-bar-css-pin.test.js`).
- **Planner/actuator split**: a pure planner returns independent actions; a thin loop runs each in its own `try`/`catch` with **no early return inside the loop**.
- **Lazy with peek.** A constructing getter paired with a `peekX()` that returns the raw slot and NEVER constructs, so quit and power paths read a thing without building it (`peekVaultStore`, pinned in `vault-power-lock.test.js`). A consumer wired before construction takes a getter, never a snapshot.
- **Cast-to-local before a chain.** Never put an inline `/** @type {any} */ (x)` cast inside a multi-line chain/argument list/ternary; bind `const anyX = /** @type {any} */ (x);` first. `// @ts-ignore` covers only the NEXT line.
- **Decide tab type with `isInternalTab()`/`isWebTab()`, never by reading `.trusted`** (trust is call-site provenance at `createTab`).
- **A destructive IPC echoes the scope the operator saw, and main re-derives the scope itself and compares before acting** (exemplar: `privacy-clear-cookies`'s `{ scope: 'site', site }` against the tab's current site).
- **One pure predicate serves the read and the write path of a destructive operation** (exemplar: `site-cookies.js` `isSiteCookie`, shared by the list and the clear).

### Internal `goldfinch://` pages — trusted-embedder security model

Internal origins (`settings`, `downloads`, `jars`, `vault`, `automation`) are equally privileged: the trust boundary is **"internal vs web," never per-page**. Security-critical.

- **The welcome surface is NOT an internal page** — a chrome-owned viewless tab with no `goldfinch://` URL. Its DOM ids/classes (`#welcome-*`, `.welcome-engine-row`) are a frozen contract (`search-engines.test.js`).
- `goldfinch` is registered privileged (`{standard: true, secure: true}`) before `app.ready`; `standard: true` is load-bearing. Served from a dedicated in-memory internal session with a **session-scoped** `protocol.handle`. **`INTERNAL_PARTITION` is single-sourced** in `src/shared/internal-page.js` — import, never re-type (drift makes every gate fail open).
- **CSP is stamped IN the response** (`INTERNAL_CSP`) — custom-protocol responses bypass `onHeadersReceived`. Don't relax without security review.
- **Route map** (`internal-page-map.js`): exact host → pathname → file; no path arithmetic, no directory passthrough.
- **The four gates**: (1) trust is call-site provenance — `createTab(url, container, { trusted: true })`, never inferred from the URL, and `onOpenTab` passes no flag; (2) trusted branch validates with `isInternalPageUrl`, untrusted with `isSafeTabUrl`; (3) session-aware `will-navigate`; (4) the protocol handler exists on the internal session alone.
- **Chrome-fetch invariant: no page-controlled URL is fetched by the chrome outside the owning jar's session.** Chrome CSP forbids remote `img-src`/`media-src` (`csp-pins.test.js`); favicons are fetched main-side and delivered as `data:` URLs; media-panel remote URLs go through the **`goldfinch-media:`** proxy, addressed by a per-tab, per-document TOKEN, never a tab number (`media-proxy-tokens.js`). Never assign an `http(s):` URL directly in `media-controller.js`. **The media list is validated in main** (`media-list.js`): `toMediaProxyUrl` answers `null` for anything else and every chrome sink assigns nothing for `null`. `download-media` accepts only http(s), `blob:` and raster `data:` images.
- **Adding an internal page**: entry tree in `internal-page-map.js`; host in `INTERNAL_HOSTS`; origin in `INTERNAL_ORIGINS` (`internal-ipc.js` AND `internal-preload.js`); chrome-side tab name in `INTERNAL_JAR_NAMES` (`tab-controller.js`); open via the trusted `createTab` path (kebab item + action in `overlay-menus.js`). `internal-page-route-closure.test.js` and `internal-host-drift.test.js` are the standing guards.

### Internal-bridge security model (`src/main/internal-ipc.js`)

`registerInternalHandler` checks BEFORE the handler: `INTERNAL_ORIGINS.has(event.senderFrame?.origin)` (destroyed frame → `null` → fails) AND `event.sender.session.__goldfinchInternal === true`. This is the authoritative boundary.

- **A read-only channel consumed by BOTH the `file://` chrome and an internal page is registered with `gate.chromeOrInternal`** (exemplar `automation:get-activity`) — never a bare `ipcMain.handle`, never `registerInternalHandler`. **The chrome never receives an automation key hash**: `settings-get` and `settings-changed` carry a main-computed `automationKeyState` (`settings-chrome-view.js`).
- **`internal-settings-set` never writes a key hash** (`automationKeyHashes`, `automationAdminKeyHash`): mint and revoke, main-side through the store, are the only writers, so the launch flag stays the only door to the admin tier. A key-map entry under a reserved identity name (`isReservedKeyName`, `src/shared/reserved-ids.js`) is never an identity.
- **Any handler that mutates settings directly must broadcast `settings-changed`** (`broadcastToChromeAndInternal`); only `internal-settings-set` does it automatically.
- **The reveal gate** (`src/main/reveal-gate.js`; reference `docs/reveal-gate.md`). Every handler that returns a secret, mints a key, lets the caller pick where an encrypted bundle is written, or **runs a program** (opening a downloaded file) asks the gate first, because the internal-origin check does not stop script an ADMIN automation key evaluated inside an internal page. The gated channels are `GATED` in `reveal-gate-wiring-invariant.test.js`. The gate applies iff an admin session was active within ten minutes or the sender's document is marked scripted; otherwise replies are unchanged. A refusal is a normal reply and every page caller handles it. **Adding a secret-returning internal channel means calling `revealGate.confirm(event, request)` after the early returns, taking the gate as a REQUIRED registrar dependency, and listing the channel in `GATED`.** **`markScripted` MUST be threaded at BOTH production `createEngine(getChromeContents` sites** (`main.js`, `app-lifecycle.js`; grep-pinned). Live runs with an admin client attached raise REAL native dialogs: don't click them, give `callTool` a >60 s timeout (more in `docs/reveal-gate.md`).
- **Listener handles**: internal-preload `on…(cb)` returns a numeric handle, `off…(handle)` removes it; call `off…` in a `{ once: true }` `pagehide` listener.

### Settings store (`src/main/settings-store.js`)

The home for app preferences — don't scatter prefs into constants or `shields.js`.

- Electron-free; `documents` row `'settings'`. `load()` **never throws** (per-key validation against `DEFAULTS`); `set()` validates before mutating. `searchEngine` must be an id in `search-engines.js`, never a user template.
- **Rule: any load path whose resolved config differs from the on-disk bytes persists it.** **Object-typed keys (`toolbarPins`) need an explicit validator** (`typeof` accepts `null`/arrays).
- **`homePageCache`/`searchEngineCache` (renderer)** are kept live by `settings-changed`, guarded `!== undefined` (never truthiness — `null` is meaningful). `createTab` is never called with a `null` URL.

### Update check (`src/main/update-check.js`, `register-update-ipc.js`, `src/shared/update-version.js`)

Daily check that never downloads automatically; the operator can ask for the installer. Reference: `docs/updates.md`. **Only `tag_name` is believed, and only as strict stable semver** (`parseStableTag`, drift-guarded against `package.json`); release and installer addresses are app-built (`releaseUrlFor`, `installerUrlFor` — never a response, `releaseUrl` or `GOLDFINCH_UPDATE_CHECK_URL`); one `net.fetch` with `credentials:'omit'`, `redirect:'error'`, `cache:'no-store'`. The checker is Electron-free and injected, started from `app-lifecycle.js`'s ready chain; **the dev override `GOLDFINCH_UPDATE_CHECK_URL` is unpackaged-and-loopback-only**. **State source of truth is main** (`getState()`, pushed via `update-state-changed`). Its channels ignore page arguments, take no reveal gate and route to the SENDER's window. ONE pure model (`update-notice-model.js`) feeds Settings -> About and the kebab; kebab state lives in `overlay-menus.js` (`renderer.js` is at its budget). Frozen ids are in `docs/updates.md`. The app never verifies, opens or runs the installer.

### Default browser (`src/main/default-browser.js`)

Two `registerInternalHandler` actions (`default-browser:get-status` / `:make-default`) take **no page arguments** and delegate to an Electron-free injected module; nothing is persisted. **win32 status is never claimed** (`isDefault: null`). The `ms-settings:defaultapps?registeredAppUser=Goldfinch` literal is the ONLY `shell.openExternal` target in `src/` (source-scan pinned; `Goldfinch` drift-guarded against `build/installer.nsh`). The NSIS include's `customUnInstall` deletes ONLY inside `${ifNot} ${isUpdated}`.

### Default PDF viewer (`src/main/default-pdf-viewer.js`; reference `docs/local-pdf.md` → *Default PDF viewer*)

Beside *Default browser*: two `registerInternalHandler` actions (`default-pdf-viewer:get-status` / `:make-default`, `internal` class, no page arguments, **not reveal-gated**) delegate to an Electron-free injected module; `defaultPdfViewer` is a REQUIRED `registerSettingsIpc` dependency. **The ONE child-process site in `src/main/**`**: `execFile('xdg-mime', <one of two literal argument arrays>, { timeout: 10000, shell: false })` injected from `main.js`; `default-pdf-viewer.test.js` pins it. **Offer, never take over**: `fileAssociations` live ONLY under `build.linux` and `build.mac` (`rank: 'Alternate'`); `default-browser-packaging.test.js` pins that, including the ABSENCE of a top-level, `win` or `nsis` entry, and that `build/installer.nsh` never writes the `.pdf` default or a `UserChoice`.

### Navigation and `beforeunload` (`unload-guard.js`)

With no listener a page's `beforeunload` guard cancels main's `loadURL`/`goBack`/`reload` silently. The ONE `will-prevent-unload` listener (`guest-wiring.js`, tab web guests only; `unload-guard-wiring-invariant.test.js`) asks `createUnloadGuard` who asked. **Operator verb** (`tab-navigate` via `runNavigateVerb`): no `preventDefault`, ONE async `dialog.showMessageBox` (never `Sync`; one per window); on Leave a 5 s one-shot bypass is armed and the verb is REPLAYED. **Automation verb** (`nav.js`, `noteAutomationVerb` threaded at BOTH `createEngine` sites): `preventDefault`, never a dialog. **No record** (a page-initiated navigation): unchanged. Trace: `GOLDFINCH_UNLOAD_TRACE=1`; mechanism and residuals: `docs/architecture.md`.

### Downloads (`register-download-ipc.js`, `download-path.js`, `download-retry.js`)

- **Records carry their partition** (a string, absent for the browser's own session); it rides the register record, the manager's builders, the store's `validateRecord` field list and the typedef together.
- **PDF / download policy (`src/main/pdf-open-policy.js` pure, `download-markers.js`; reference `docs/download-policy.md`).** A PDF opens in the tab; a page cannot start a download on its own. Exemptions (media-panel record, non-web-guest) sit BEFORE the gesture rule. **A block is silent**: `preventDefault`, no record, no UI. **Fail-closed wiring**: the policy needs `isWebGuestWcId` AND `downloadMarkers` together; `download-policy-wiring-invariant.test.js` pins the production wiring, every `open-tab` sender's FIFO push and `markOperatorNavigation` at both `createEngine` sites.
- **Retry goes through the owning jar**: `session.fromPartition(record.partition).downloadURL(url)` — never a chrome view or last-focused accessor; `planRetry` (pure) refuses with a reason code.
- **`sanitizeFilename`** replaces control, Unicode format, separator and lone-surrogate characters with `_` FIRST, then checks reserved device names and truncates in UTF-8 bytes keeping the extension.
- **One open function**: `shell.openPath` is called from exactly one function in `src/main/**` (`openDownload`; source-scan pinned); the chrome's `open-downloaded-file` and the downloads page's `open` both go through it, and it asks the reveal gate first.
- **Confirmation before running a downloaded program is the operating system's**, except while the reveal gate applies: no in-app executable-class list, confirmation or extension forcing. Live runs save into the operator's REAL downloads folder: use a run-unique prefix and delete by exact name.

### Toolbar pins and DevTools

- `applyToolbarPins(pins)` toggles `.hidden` only; unpinned ≠ disabled (panels/shortcuts stay active; skip `.focus()` on a hidden button). Right-click Unpin sends `unpinToolbarItem(item)`; main validates the item and **must spread the full current map** (`{ ...settings.get('toolbarPins'), [item]: false }`). Main is the single settings writer.
- **DevTools** (`devtools.js`): handlers act on the PASSED wcId (TOCTOU — never `activeTab()`) and refuse internal/dead contents. Open DevTools takes Chromium's single CDP slot, so `readAxTree`/`scroll` return `debugger-unavailable`.

### Page context menu

Web-content-only (guest `context-menu` inside the `!__goldfinchInternal` guard is forwarded to the owning chrome). Pure `pageContextModel` builds **NAMESPACED ids** (`link:*`/`image:*`/`sel:*`/`edit:*`/`spell:<index>`/`action:*`); spelling dispatches by INDEX so guest strings never round-trip as commands. Dispatch validates every id, allowlists edit actions, and acts on the wcId captured at right-click (TOCTOU). `canBookmark`/`isBookmarked` come from the chrome's own tab/cache, never guest `params`.

### Menu-overlay sheet

All chrome menus composite above the live guest from a per-window lazy transparent overlay `WebContentsView` (`menu-overlay.*`, `menu-overlay-manager.js`; reference `docs/renderer-menu.md` → *Menu-overlay sheet: rules and protocol*). Show = `addChildView` AFTER the guest (z-order); never focused before model init; covers the guest region only. Chrome owns triggers/models/actions; the sheet holds **no business logic or privileged APIs**, uses `textContent` only, and runs the APG keyboard contract.

- **⚠ On a tab SWITCH, close the menu BEFORE resizing the sheet.** Resizing then hiding the sheet in one tick leaves `document.visibilityState` stuck `'hidden'` for the window's life: pixels never repaint.
- **Protocol**: chrome→main open/close carry a chrome-minted monotonic token (stale tokens dropped); main→chrome `menu-overlay-closed` (7) is emitted BEFORE `menu-overlay-activated` (6). Every hide routes through the idempotent `closeMenuOverlay(reason)`.
- **⚠ Eager close scrub — SECURITY.** Every close sends the sheet a close message that runs `menuController.closeAll()` immediately; `openMenu` shows synchronously before `deliverInit` crosses IPC, so a lazy scrub leaves the prior card's secret in the DOM. **Do not "simplify" to scrub-on-next-init.** (Same-menuType replace deliberately doesn't scrub.)
- **Arming axis.** A menu type listed in `src/shared/sheet-arming.js` (`vault-picker`, `cert-picker`; the one place to opt another in) ignores ACTIVATION for 500 ms after every init: a TIMESTAMP gate in `createSheetReport.begin(token, delayMs)`, derived from the sheet's OWN menu type.
- **Vault credential sheets survive window blur; lock closes them.** The per-open `survivesBlur` axis (never reuse `dismissible`/`keepFocus`) is decided ONCE in `overlay-menus.js`'s `open()` against `src/shared/vault-blur-survival.js` and threaded through BOTH guards. Every vault lock fans a HARD `closeMenuOverlay('vault-lock')` to all windows.
- **All `menu-overlay:*` handlers are sender-validated by webContents identity**, never payload-declared. **Any state-CHANGING sheet→main channel carries four guards in order**: sender identity and `current.menuType` match (the gate's `sheet` class, from the `SHEET_MENU_TYPES` row), token freshness and a business gate (inline; exemplar `cert-override-proceed`). The sheet is not in `tabViews`.
- **`sheet-accelerator.js` hand-mirrors `keydownToAction` — change both together (the drift guard in `sheet-accelerator.test.js` goes red on a one-sided chord).**
- **The corner save prompt is NOT on the sheet — it is a separate per-window view** (`save-prompt-manager.js` on `rec.savePrompt`; narrow `save-prompt-preload.js`), because the sheet swallows every click over the guest and there is ONE per window. Never focused on show; it has its OWN close channel (`save-prompt-closed`, never channel 7). On a tab switch the prompt is closed BEFORE the find/sheet `syncBounds` fan-out, and on window `close` it is torn down FIRST. Window-blur is fed from EVENTS only, never `win.isFocused()`. Fail-closed to automation (`isSavePromptContents`, grep-pinned at both engine sites).

### Chrome indicators (pure decision models)

The automation, vault and downloads indicators each split their truth table into a **pure, DOM-free model** the chrome imports: it projects the latest pushed snapshot to a render model, never caches, never throws, and is unit-tested without DOM or clock (`automation-indicator-model.js`, `vault-indicator-model.js`, `downloads-indicator-model.js`). Automation `admin` (rainbow) mode shows only when the admin key is enabled AND active; a color renders only if it passes `isSafeColor`.

- **Per-tab pushed-state rules.** (a) A NEW per-tab state gets its OWN owner-routed channel; never ride a push whose chrome handler has unrelated side effects. (b) An indicator never claims a state main hasn't pushed. (c) The controller that stores a pushed state refreshes its own rendered consumer in the SAME handler.


### App database (`src/main/app-db.js`)

Durable substrate for the config stores, bookmarks and cookie bookkeeping on built-in `node:sqlite` (no native module; experimental). **Every Electron bump runs the checklist in `docs/electron-bump-checklist.md`** (gates, the live specs, the measured-premises table, the stamp to update); the cookie-isolation `enable-features` name failing open is the reason it cannot be skipped. Independent of `history.db`; one `documents` row per config store; opened in `initProfileAndStores`, closed at `will-quit` after the `before-quit` snapshot writers.

- Migration imports legacy files once and renames them `.migrated`; once a row exists legacy files are ignored. A corrupt `app.db` is quarantined WHOLE to `.corrupt-<ms-epoch>` and recreated; a migration-STEP bug (`err.errcode`) propagates instead. Reference: `docs/architecture.md` → *Persistence, history, jars…*.

### History store (`src/main/history-store.js`)

Recorder gates in order: registered-jar allowlist → `http(s)` → per-jar 30 s duplicate suppression. `history-changed { jarId }` is an invalidation: mutations broadcast only `{ jarId }` and subscribers re-query (same for `jars-changed`/`bookmarks-changed`).

- Page-controlled text is bounded before it is stored (`history-recorder.js`): title ≤ 512 characters and one write per tab per second; an address over 8,192 characters is NOT recorded (never truncated); the stored address never carries `user:pass@` (`displayUrl`); `sanitizeSearchQuery` caps 256 characters / 16 tokens.
- Never mix a bare `?` with numbered `?1`/`?2` in one SQLite statement; keep FTS5 on the default `unicode61` tokenizer (a `tokenchars` override silently breaks prefix search).
- `handleClearData` dispatches on `d.custom === 'history'` FIRST. `identity-new` does NOT purge history.

### `goldfinch://jars` page and data panels

Burner has no tabs (driven by `row.isBurner`, never an id check). Panel ids use a double hyphen `jar-<jarId>--<panelId>`. **The cookie list payload (`jars-cookies-list`) never carries a `value`**: a value is fetched one at a time on an operator click through `internal-jars-cookies-value` (reveal-gated), rendered `textContent`-only and removed on re-hide or re-render; never add a value to the list, cache values, or render one without a click. `cookies.remove` deletes every CHIPS partition's copy. Retention sweep (`retention-sweep.js`): the cookies listener SKIPS deletion on `cause === 'overwrite'`; snapshot aged-out origins BEFORE the history prune in both `pruneAllJars` and `handleSetRetention`; every cookie-listener write checks `appDb.isOpen()` and is try/caught. `jar-data-changed { jarId, classes }` fires on sweep COMPLETION only.

### Address-bar suggestions

Dispatched by INDEX (`sug:<i>`); history and bookmarks are queried with `Promise.allSettled`, never `Promise.all`; `shouldQuery` is a positive allowlist (burner/internal never query) and responses re-validate it at arrival. The closed-sink clears `suggest.items`/`selectedIndex` only for reasons OTHER than `activated`, because the following `sug:<i>` dispatch must still resolve the clicked row.

### Bookmarks

Jar-scoped end to end (`bookmarks-store.js`, stateless and jarId-first: an id alone never authorizes a mutation). `bookmarkUrlsMatch` (exact string equality) is the ONE identity predicate. **The chrome is the sole bookmark-mutation issuer** (the edit popover submits via `menu-overlay:bookmark-edit-submit`; the jar is captured at popover open). The chrome cache evicts dead jars on `jars-changed` through its OWN subscription and drops a late fetch for an evicted jar; the bar adds no `onBookmarksChanged` subscription. Middle/Ctrl+click opens with the three-arg `createTab(url, activeContainer(), { background: true })`. `BAR_GAP`/`BAR_PADDING_X`/`CHEVRON_WIDTH` in `bookmarks-bar.js` are a pinned CSS↔JS pair (`bookmarks-bar-css-pin.test.js`).

### Chrome panel in the guest slot, TLS, crash and hang

- **Guest-slot panels** (load-failure, crash, welcome) are chrome DOM shown OPPOSITE the guest. Visibility is the ONE predicate `guestTakenOver(entry)` (`applyGuestVisibility`); never read a bare `entry.loadFailure`. Each state has its own owner-routed channel; `activateTab` projects exactly one panel (crash > load-failure > welcome > none).
- **TLS trust** (`cert-trust.js`): `certificate-error` is answered synchronously exactly once, in a guarded `finally`. Override memory is `partition + host:port + fingerprint`, in memory only, never widened to the host; the proceed channel is four-guarded and takes host/fingerprint/URL from the tab's ENTRY. `cert-observer.js` records but never decides. `cert-override` is never admitted to automation.
- **Crash/hang**: no guest ever auto-reloads; kill-and-reload gates on `entry.killRequested` ALONE, never `reason`.
- **Chrome recovery** (`chrome-recovery.js`): reloads the chrome in place; `record.restoreTabs` is NEVER nulled; `window-boot-config` checks `recoverTabs` BEFORE `restoreTabs`; cap 3 per 60 s. `queueChromeSend`/`sendOrQueue` is the ONE boot-gate for per-tab pushes; the six deliberately unqueued `chromeForTab(…)?.send` sites in `guest-wiring.js` are pinned by channel in `guest-wiring.test.js` (a seventh fails).

### Tab strip

- A tab may have `wcId === null` (viewless welcome); `attachView(tab, url)` is the ONLY place it gets a view, and it is never in main's `tabViews`.
- A `@container` rule targeting the container element itself is a silent no-op: `.tab` is the pure sizing container (no padding).
- DOM order is the single order authority: `orderedTabIds()`/`commitTabMove`, never `[...tabs.keys()]`.
- Pointer close (✕/middle-click) activates the tab under the cursor through `closeTab(id, { pointer })` — passed ONLY by those two sites; every other close keeps the fallback.
- Tab drags are native DnD and fire no trailing `click`, so the click handler's activate is unconditional.
- **Tab is one cycle between the chrome and the page**: planner `src/shared/tab-cycle.js`, keydown in `chrome/shortcut-controller.js` (own listener, never folded into `keydownToAction`); the page → chrome handoff focuses the chrome view first (`guest-tab-boundary`). **A takeover hands the keyboard to the chrome** (`reclaim-chrome-focus.js`). The observable is `enumerateWindows()`'s `keyboardFocus`, not `document.activeElement`. `renderer.js` is untouched.
- All global shortcuts go through `keydownToAction`. The closed-tab stack is one global main-owned stack with a positive persist-jar allowlist; `tab-create` with `restoreHistory` SKIPS `loadURL`. Tab-context batch closes activate the ANCHOR first.

### MCP automation (`src/main/automation/`)

`engine.js` is the single entry point; op modules (`tabs.js`, `nav.js`, `input.js`, `observe.js`, `resolve.js`) hold logic, are Electron-free with `deps()` rebuilt per call, and key state on `wcId`, never a `wc`. Full rules and measurements: `docs/mcp-automation.md` → *CLAUDE.md reference: MCP automation rules*.

- **Read/act asymmetry**: ops needing rendered output (`actOn`/`actOnPaced`/`scroll`, `captureScreenshot`, `readAxTree`, `printToPDF`, `findInPage`) resolve → activate → re-resolve → act; `readDom` and `evaluate` do NOT activate. Pinned in `automation-observe.test.js`; don't harmonize.
- **Injected input is automation's, not the operator's.** Every `sendInputEvent` sits inside `input.js`'s `withInjection` (`injected-input-invariant.test.js`), which raises per-tab counts in the ONE `injected-input.js` store (threaded at BOTH production `createEngine` sites like `markScripted`, grep-pinned). All tiers: the vault click witness ignores input while it is up. Jar tier (`deps.jarTier`, set ONLY by `mcp-server.js`'s `getEngine`): the guest `before-input-event` handler skips every shortcut branch.
- **CDP lives only in `cdp.js`**, limited to `readAxTree` + `scroll`; route any new debugger need through it. `executeJavaScript` is the main→guest read path.
- **Sheet gate**: `resolveContents` admits the sheet only when its CURRENT menuType is in `AUTOMATABLE_MENU_TYPES` (`resolve.js`) AND the op opted in with `allowSheet` (exactly `readDom`, `readAxTree`, `captureScreenshot`) — allowlist on both halves, never a denylist, at every tier. `sheetMenuFor(wc)` is threaded at BOTH `createEngine` sites (grep-pinned, fail-closed).
- **Standing unobservable-surfaces list** (check before writing an AC against a surface):
  - Menu-overlay sheet: readable but not scriptable under the four allowlisted menuTypes; fully unobservable under every other; `evaluate`/`injectScript` refused on it unconditionally.
  - Toast layer: wholly unobservable at every tier.
  - Cross-site OOPIF input: undeliverable (`click`/`pressKey` land on the top document; `scroll` does reach the PDF viewer).
  - Downloads popup sheet: unobservable.
  - Save-prompt view: presence via census only (`savePromptVisible`/`savePromptPaused`, no wcId); content and input unobservable at every tier.
  - Wayland popup/native-window appearance and placement: by-eye only.
  - **OS keyboard focus after a native view hide/show, under real input**: unobservable (injected input is not the operator's, and `document.activeElement` is not OS focus).
  - **Spec-authoring rule**: a behavior-spec step whose ACTION targets any surface above is pre-marked `[by-eye]`/HAT or redesigned at authoring time; a step that depends on OS keyboard focus after a native view hide/show is `[by-eye]`/HAT; a step that passes through one of these limits is a false pass.
- `runSerialized` (`automation/toggle.js`) is the shared mutex; prefer it over a bare `await prior`.
- `evaluate` takes `expression` (a wrong key silently returns `{ok:true}`); the `reload` tool refuses internal tabs, so use `location.reload()` via `evaluate`.

#### MCP transport (`@modelcontextprotocol/sdk`)

The sanctioned first runtime dependency: pinned to an EXACT version, imported ONLY in `mcp-server.js` + the `main.js` mount. `http.createServer` on `127.0.0.1` only. **The Origin/Host guard (`origin-guard.js`) runs FIRST** (DNS rebinding); denied requests get 403 and never reach the SDK. `openTab`-`null` and `debugger-unavailable` are normal results, not `isError`. Session bounds: 8 per key (`MAX_SESSIONS_PER_IDENTITY`), global 64 → 429; there is no idle timeout. The repo `.mcp.json` ships empty. Reference: `docs/mcp-automation.md`.

### Password vault

Encrypted per-jar + global vaults: `.gfvault` files + `manager.json` under `userData/vaults/` (not `app.db`), `node:crypto` only. **Full reference: `docs/vault.md`** (the carried-over rules are in its *CLAUDE.md reference: password vault rules* section). Code: `src/main/vault/`, `src/shared/vault-*` (`vault-item-schema.js` is the secret/non-secret SSOT), `vault-controller.js` (chrome), `pages/vault*.js`.

- **Version and id are explicit**: no vault-crypto call relies on a default version or vault id (`vault-binding.test.js` pins argument counts); the access-envelope AAD is pinned at 1 (`ACCESS_ENVELOPE_AAD_VERSION`); a file's own `vaultId` is a diagnostic only and never chooses a slot read's decrypt id. `READABLE_VAULT_VERSIONS = {1, 2}` (permanent), `WRITE_VAULT_VERSION = 2`; a writer that rewrites an existing document KEEPS its version; `<id>` in the AAD is the SLOT's id.
- **Upgrade**: `_installMrk` calls `_upgradeVaultFiles()`, which is SYNCHRONOUS (no `await`, source-scan pinned) and never throws; a stray vault file is never bound or deleted; no persistent backup is kept. Reference: `docs/vault.md` → *The upgrade*.
- **Every lock trigger calls the store's single `lockNow()`** (idle, `powerMonitor` events via `vault/power-lock.js`, quit via `lockVaultForQuit` BEFORE `getMcpServer()?.stop()`). `before-quit` order: secret-clipboard flush FIRST (own `try`), then snapshot/history steps, the quit lock, the MCP stop. `onLock` clears reveal-gate grants.
- **Clipboard and file modes**: every secret clipboard write goes through `secret-clipboard.js` (`write(text, {secret})`, `flush()`; a source scan fails on any raw `clipboard.writeText(`/`write(`/`clear(` in `src/main/**`). Electron's `clipboard.readText()`/`writeText()` are PROMISES: await them (premise row in `docs/electron-bump-checklist.md`). Vault files are written `0600` (dir `0700`) through `file-modes.js`, `writeFileAtomic`.
- **The vault admin key has two kinds**: a `GFADMIN-` secret and the retired X25519 pair, which is read-only — **no code writes X25519** (`no-x25519-writer-invariant.test.js`). `store.adminLockState()` is the one reader. `retiredAdminLock` is NOT sent to guests; the step-up sheet's mode set is closed (an unknown mode is `'refused'`).
- **Fill trust boundary.** No master-equivalent secret enters the vault PAGE DOM; entry/display go through the chrome-owned sheet over a **dual-zeroized Buffer channel** (`Uint8Array`, never a JS string); one-time key displays are dismiss-locked.
- **Raising the picker: main witnesses the click, the page-side message is a hint** (`vault/gesture-witness.js` fed by one `input-event` listener per tab guest, ignoring input while automation injects; never `before-mouse-event`). `guest-vault-gesture` / `guest-vault-icon-menu` are `activeOnly` and admitted by `vault/gesture-verifier.js`. Acceptance mints a per-open picker context (`vault/picker-context.js`); `vault-reachable-items` / `vault-fill-human` / `vault-fill-generated` refuse without the live id, and a fill of EVERY type needs the tab still at the context's origin. Human fills are marked `{ human: true }` and have NO first-form fallback (`requireOrdinal`). Reference: `docs/vault.md` → *The fill trust boundary*.
- **Automation is fill-only and login-only** (`vaultUnlock/List/Totp/Fill/AnswerAuth`): a password is never returned; card/identity are excluded by `item.type !== 'login'` filters in `vault-context.js`; audit logs never a secret; the operator's lock zeroizes every MCP session's vault keys. Browser CSV import has no automation-reachable initiator and awaits a main-side native confirm BEFORE `pending.take()`.
- **Card/identity fill is not origin-MATCHED**, but needs the picker context's committed origin to equal the tab's, asks once on a site not in `confirmedOrigins` (`confirm-needed`; only the confirmation view's Fill sends `confirm: true`), and the fill branch is chosen by the STORED item's own `type`. `AUTOCOMPLETE_ROLES` and `ROLE_ALTERNATIVES` must NOT be consolidated. Precedence login > card > identity; ONE identity profile per vault at EVERY write path. **Adding an item type means editing four sources in parallel**: `SCHEMA`, `vault-store.js` `ITEM_TYPES`, `vault-editor-model.js`, `vault.js` `ITEM_SUBSECTIONS`.
- **Save moment: read at gesture, release at settle — never read at settle.** A trusted click/Enter (`isCaptureGesture`) snapshots the isolated world's entries and HOLDS them main-side; `did-navigate`/field-detach only RELEASES. The corner **save prompt** is its own per-window view, never the sheet; `save-prompt:save` carries four guards; a locked-vault offer's only write is consent-gated (`save-prompt:consent` → `vault-capture-finalize`); `captureSave(` call sites are source-scan allowlisted. Details: `docs/vault.md` → *The save prompt*.
- **The isolated world is the read substrate and carries no policy**: web guests run `contextIsolation:false`, so only an isolated world is immune to spoofed accessors (`vault-entry-observer.js`; `vault-entry-tracker.js` is the main-world policy half). Fills run IN the isolated world with an integer ORDINAL; provenance is value-bound, never a sticky flag.
- **Observer build**: a throw inside an isolated-world script RESOLVES `undefined`; `ensureInstalled()` asserts `result.installed === true` (`scripts/build-preload.mjs`).
- **Password roles / generate**: ambiguity is a missed capture, never a wrong value; rotation must REASSIGN `rec.username`. **The chrome NEVER holds a generated password** — main generates and delivers over `vault-fill-generated` (human deps only, never MCP); `fillGeneratedForm` has NO first-field fallback on a stale ordinal.
- **Cross-vault copy** (`VaultStore.copyItem`) is a main-side two-call protocol: a stale commit and Skip never write.

### Auth challenges (HTTP basic auth + client certificates)

`src/main/auth-challenges.js`: one Electron-free store behind `app.on('login')` and `app.on('select-client-certificate')` (both `preventDefault()`ed), per-window FIFO queues, presented as `auth-basic`/`cert-picker` sheets.

- **Every Electron auth callback is resolved exactly once — `resolveOnce` is the SINGLE callback site** (source-scan pinned). Close reasons are resolution or occlusion (which re-presents later); never add a close path that can leave a callback dangling.
- The realm is cleaned in main before it is stored (`cleanRealm`: quotes and control characters removed, 120 characters).
- Cert selection is human-only: agent seams (`getPendingChallenge`/`answerWithCredential`) kind-filter to basic-auth.

### Non-obvious gotchas

Reference for each: `docs/architecture.md` → *Auth challenges, gotchas, formatting*.

- **`asar:false`**: `src/**` must stay unpacked (internal-page `path.join(__dirname, …)` resolver).
- **Node-vs-Blink origin**: Blink serializes the scheme origin as `goldfinch://settings`; Node's `new URL(...).origin` is `'null'`. Do NOT "fix" `INTERNAL_ORIGINS` to match Node.
- **Electron `findNext: true` means START A NEW find session**, not step.
- **Focus-then-send**: a branch forwarding a keyboard-expecting action to the chrome view must `getChromeContents()?.focus()` BEFORE `.send(...)` (`handleCrossView`, `guest-tab-boundary`).
- **Patch in place, never rebuild**, whatever holds `document.activeElement`, on broadcast-rendered pages.
- **Vault stores load loudly**: a tampered/unknown-version `.gfvault`/`manager.json` throws and is NEVER quarantined.
- **Packaged builds have three runtime fuses off** (`package.json` `build.electronFuses`); `scripts/check-fuses.mjs <binary>` pins the table (`docs/RELEASING.md` *Runtime fuses*). **Never launch a packaged build on a dev host without BOTH `HOME` and `XDG_CONFIG_HOME` redirected** (`docs/dev-testing.md`).
- **Launch switches** (`src/main/launch-switches.js`): a packaged build strips or refuses switches that turn off protections, asking `app.commandLine.hasSwitch`. The one block in `main.js` sits after the dev `setPath('userData'` redirect and BEFORE `requestSingleInstanceLock()`; it contains no `appendSwitch`; `removeSwitch(` appears in exactly two `src/main/**` files (`launch-switches-placement.test.js`). A new dangerous switch is a table row plus a measurement; when in doubt it is refused (`docs/RELEASING.md` *Launch switches*).
- **Crash log** (`crash-log.js`) records a closed eight-key set (source-scan pinned). **`crashReporter.start()` sits AFTER the dev-profile `setPath('userData')` redirect, with NO `submitURL`** and no `addExtraParameter`.
- **Single-instance lock + external URLs**: `app.requestSingleInstanceLock()` sits AFTER the dev `setPath('userData')` redirect and BEFORE `crashReporter.start(`/`registerAppLifecycle(` (`single-instance-lock-order.test.js`); the loser does `app.exit(0); process.exit(0)`, never `app.quit()`. OS-handed URLs go through ONE pending buffer (`filterLaunchUrls`: http/https, deduped, cap 20) and the owner-routed `open-external-urls` channel; the chrome opens them via `createTab(url, null[, { background: true }])` ONLY — never `trusted`, never a container (`external-urls-wiring.test.js`).
- Frameless window: Close is `win.close()`, NOT `app.quit()`. Find-in-page, the sheet and the corner save prompt are per-window overlay views, none in `tabViews`.

### Formatting is Prettier's

`.prettierrc` is the one source of style; `npm run format` before committing; `npm run format:check` is the CI gate. Two line budgets in `test/unit/seam-contract.test.js` are pinned against Prettier output, counted as `split(/\r?\n/).length` (one MORE than `wc -l`): `RENDERER_LINE_BUDGET` **1448** (zero headroom; `src/renderer/renderer.js`; retarget the ONE module `test/helpers/renderer-line-budget.js` when the count changes) and `BOOKMARKS_BAR_LINE_BUDGET` **1100** (`src/renderer/chrome/bookmarks-bar.js`). A file at budget needs an extraction, not a compaction.

## Release / CI

Both workflows are supply-chain hardened; preserve these invariants (reference: `docs/RELEASING.md`):

- **All `uses:` pinned to full commit SHAs** with a trailing `# vX.Y.Z` comment — never mutable tags, including when accepting a Dependabot PR (resolve the new version's commit SHA).
- **Least privilege**: top-level `permissions: contents: read`; only `create-release`, `upload` and `publish-release` escalate to `contents: write` per-job (`upload` alone also holds `id-token: write` and `attestations: write`). **`build` never** (it runs project code: `contents: read`, no token or secret, `persist-credentials: false`, `--publish never`; its Linux entry runs `npm audit --audit-level=high` BEFORE `npm ci` with no `continue-on-error` — fix an advisory with a bump, never by lowering the gate). `upload` runs no project code and verifies names and SHA-256. A release holds the five installers and no updater metadata. `test/unit/release-workflow-invariants.test.js` pins this; `artifactName` in `package.json` is pinned to the README links by `test/unit/artifact-names.test.js`.
- **PR-time checks run in `.github/workflows/ci.yml`** on every pull request and push to `main`: `npm ci → test → typecheck → lint → format:check → npm audit --audit-level=high → package → fuse check`; its "Build check (linux)" job is a required check on `main`. Accepted prerelease gap: `docs/RELEASING.md`.

### Cutting a release (`build.yml`, on `v*` tag push)

Tag-driven — full flow in `docs/RELEASING.md`. The version bump arrives by **pull request** (`release-prep/vX.Y.Z`, `npm version patch --no-git-tag-version`, commit by hand, squash-merge), then the **merged commit on `main`** is tagged (`git tag -a vX.Y.Z`, `git push origin vX.Y.Z`). A stable tag whose commit is not reachable from the default branch is refused by `create-release`. **Rollback is "publish the next patch version", never re-tag** (immutable releases). Release notes are one hand-written file per version, `docs/releases/vX.Y.Z.md` (`npm test` fails without it for `package.json`'s version). App icon: `build/icon.png`.

## Flight Operations

This project uses [Flight Control](https://github.com/msieurthenardier/mission-control) via the `mission-control` Claude Code plugin. Skills are invoked as `/mission-control:<skill>` from this project's root.

**Before any mission/flight/leg/squawk work, read these files in order:**
1. `.flightops/README.md` — What the flightops directory contains
2. `.flightops/FLIGHT_OPERATIONS.md` — **The workflow you MUST follow**
3. `.flightops/ARTIFACTS.md` — Where all artifacts are stored
4. `.flightops/agent-crews/` — Project crew definitions for each phase (read the relevant crew file)

**Flight Director role.** This session — the one the human talks to — is the Flight Director: it runs the Flight Control skills, plans directly, and orchestrates spawned crew, and never edits source itself. Spawned agents are crew, never the Flight Director. When a human says a leg is ready to implement, invoke `/mission-control:agentic-workflow`. Do not read the leg spec, plan execution steps, or execute commands directly — the skill orchestrates separate Developer and Reviewer agents and emits `[HANDOFF:...]` and `[COMPLETE:...]` signals. Planning skills (`/mission-control:mission`, `/mission-control:sortie`, `/mission-control:flight`, debriefs, `/mission-control:routine-maintenance`) produce artifacts only and never modify source files.

**Spawned agents** (Developer, Reviewer, Architect, Executor, Validator) do not have the Skill tool. Everything they need is in `.flightops/`; they must not try to load plugin skills.

**Methodology drift.** A SessionStart notice from the plugin means this project is behind the installed plugin version. Recommend `/mission-control:preflight-check` or `/mission-control:init-project` to bring it current; never apply migrations by hand.

**Project-specific planning rules (this file, not `.flightops/` — those two files are synced from the plugin and overwritten on `init-project`, so a rule that lives only there is lost on the next sync).**
- A leg's live smoke test exercises **every existing apparatus primitive** against the leg's new state (census, windows, capture, evaluate, …) — not only the primitive the leg added.
- A design decision that installs a **global hook** (`crashReporter`, an `app.on` listener, a session-wide listener, …) lists which earlier spike premises it could change, and **re-runs** them in that leg.
- An AC that changes a **shared mechanism** (live regions, focus, the render/refresh cycle, the sheet) lists every existing feature sharing it and asserts they're unaffected (M22 F1: a scoped `aria-live="off"` silenced Access-keys announcements).
- **Verbatim extraction TDZ checklist item**: anything referenced above the construction site needs a getter or a hoisted declaration — a straight cut-and-paste of code into a new scope can silently turn a working reference into a `const`/`let` TDZ `ReferenceError`.
- **A write-targeting picker never defaults to a real destination** — a disabled placeholder option (Sortie 04 F3, squawk 0146).
- **Every AC that relies on an existing primitive is checked against that primitive's actual signature at design review** (Sortie 04: `openModal` has no submit-label setter).
- **A refusal that compares an IPC-supplied value rejects a non-string BEFORE comparing**, and its tests send an array and an object through the real store, not only a mock (Mission 23: a `===` guard on a key name was bypassed by a non-string the store then coerced, found at Flight 1's review and built again in Flight 2's `admin-key-name` leg).
- **Gates run on the staged tree**: `git add` first, then `npm test` / `typecheck` / `lint` / `format:check`, then commit — a test that scans tracked files (`path-hygiene.test.js`) cannot see an untracked flight directory (Mission 25 Flight 1: an untracked flight log hid a `path-hygiene` failure until merge, and `main` went red).
- **Every claim that existing code already does something — in a design decision, a platform check or a leg's context — cites the call site that does it** (Mission 23 Flight 2: "the vault is locked at quit" rested on a comment about a hook that was never wired, and "an unknown session id gets the wrong status" was already handled; both fell to "show me the line").
