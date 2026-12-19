# Leg: pdf-default-viewer

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

The operating system knows Goldfinch can open PDFs, and Settings offers to make it the default PDF viewer wherever the OS lets an app do that. Where the OS does not, Settings says where the OS's own setting is. Nothing ever takes the `.pdf` default without the operator choosing it.

The leg covers:
- **Packaging (DD7):** Linux and macOS declare the PDF association through electron-builder under their platform configs only. Windows declares an "Open with" offer and a Default-apps capability through `build/installer.nsh`, and never writes the `.pdf` default.
- **The Settings row (DD6):**
  - Linux packaged deb: runs one fixed `xdg-mime` command.
  - Windows: opens Default apps.
  - macOS: tells the operator where the setting is.
  - AppImage and dev builds: "not supported here".

## Context

- **DD6, DD7 and DD13** in flight.md are the design. **Leg 1 row 22** (flight log): `xdg-mime query default application/pdf` answers `goldfinch.desktop` whenever a `.desktop` file declares the type, even before anyone chose it (fallback). `xdg-mime default …` writes only `$XDG_CONFIG_HOME/mimeapps.list`.
- **FD ruling on that finding (2026-12-18):** status comes from `xdg-mime query default application/pdf`, which is the answer `xdg-open` itself uses. So a fallback "goldfinch.desktop" means PDFs really do open in Goldfinch through `xdg-open`. The row's copy states the effect, not the choice: "PDFs open in Goldfinch." rather than "You chose Goldfinch". A desktop environment that uses its own resolver (e.g. GNOME `gio`) may differ; the copy does not claim otherwise, and the HAT records what this machine's file manager does.
- **Existing pattern to mirror** (sortie 01's default browser):
  - `src/main/default-browser.js:14-66` (`createDefaultBrowser({ app, shell, platform, env, logger })`, `support()` → `'dev'|'appimage'|'platform'|null`, `getStatus`, `makeDefault`, `WIN_DEFAULT_APPS_URL` at `:10`);
  - `src/shared/default-browser-row-model.js` (pure `COPY` + row model);
  - `register-settings-ipc.js:168-172` (two `registerInternalHandler` actions that ignore every argument);
  - `main.js:2285` (construction);
  - `internal-preload.js:208-218` and `renderer-globals.d.ts:740-741` (bridge);
  - `settings.html:75-79` (row, stable ids);
  - `settings.js:532-~600` (inline IIFE controller: coalesced refresh, issued-counter staleness, patch in place);
  - `internal-page-map.js:25` (route for the row model);
  - `ipc-channel-table.js:208-209` (two `internal` rows).
- **`src/main` has no `child_process` use today.** This leg adds exactly one `execFile` call site.
- **Packaging state:**
  - `package.json` `build` has `desktopName` (`:6`), `deb`/`mac`/`win`/`nsis`/`linux` blocks (`:61-97`), `protocols` http/https (`:84`), `nsis.include` `build/installer.nsh` (`:82`), and no `fileAssociations` anywhere.
  - `build/installer.nsh` (49 lines) registers the browser; every delete sits inside `${ifNot} ${isUpdated}`.
  - `test/unit/default-browser-packaging.test.js` has 6 tests, including the structural delete-guard check (`:74`) and the `registeredAppUser` drift guard (`:92`).
- **IPC table** is at 214 rows after Leg 4.

## Inputs

- The files cited above.
- The electron-builder sources cited in DD7: `platformPackager.js:~582-584`, `NsisTarget.js:~739-740`, `LinuxTargetHelper.js:~260-272`, `FpmTarget.js:~225`, `templates/nsis/include/FileAssociation.nsh:65-67,99-101`. Re-verify them against the installed version under `node_modules/app-builder-lib`.
- Leg 1's scratch `xdg-mime` recipe (flight log row 22).

## Outputs

- **Main:** `src/main/default-pdf-viewer.js`, an Electron-free injected module (or an extension of `default-browser.js`; record the choice), plus two `registerInternalHandler` actions and two `ipc-channel-table.js` rows (214 → 216; the count pin, the `internal` class count and CLAUDE.md move together).
- **Shared:** `src/shared/default-pdf-viewer-row-model.js` (pure copy + model), routed in `internal-page-map.js`.
- **Settings page:**
  - a new row in `settings.html` with stable ids;
  - a controller extracted to `src/renderer/pages/settings-default-pdf-controller.js` with injected deps (the `settings-about-controller.js` pattern): its own flat route and its `eslint.config.mjs` module-list entry;
  - bridge entries in `internal-preload.js` and `renderer-globals.d.ts`.
- **Packaging:** `package.json` `fileAssociations` under `linux` and `mac` only, and `build/installer.nsh` additions.
- **Tests, README and CLAUDE.md.**

## Acceptance Criteria

1. **Module** (`createDefaultPdfViewer({ app, shell, execFile, platform, env, logger })`, Electron-free).
   - **`support()`** returns the same reasons as the browser row: `dev` (unpackaged), `appimage` (`APPIMAGE` set), `platform` (anything but linux/win32/darwin), else `null`.
   - **`getStatus()`** (async) returns `{ supported, reason, isDefault, platform }`:
     - **linux:** runs `execFile('xdg-mime', ['query', 'default', 'application/pdf'], { timeout: 10000, shell: false })`. `isDefault` is `true` iff the trimmed stdout equals `goldfinch.desktop`; any error (missing binary, non-zero exit, timeout) gives `isDefault: null` and logs the error class only.
     - **win32 and darwin:** `isDefault: null` (never claimed).
   - **`makeDefault()`:**
     - **linux:** runs `execFile('xdg-mime', ['default', 'goldfinch.desktop', 'application/pdf'], { timeout: 10000, shell: false })`, then re-reads the status. It returns `{ ok, status }`.
     - **win32:** `shell.openExternal(WIN_DEFAULT_APPS_URL)`, imported from `default-browser.js`, never a second literal.
     - **darwin:** `{ ok: false, status }` with no action. The row shows instructions instead of a button.
     - **When unsupported:** `{ ok: false, status }`.
   - **Source-scan pins:** `execFile` is called from exactly one file in `src/main/**` with exactly these two literal argument arrays and `shell: false`. No `exec(`, `spawn(`, `execSync` or `shell: true` appears anywhere in `src/main/**`. Neither call takes an argument from a caller. `ms-settings:` stays a single literal in `src/`, the existing `openExternal` pin, which is re-checked.
   - **Unit tests** use a fake `execFile` and cover: every platform and reason; a missing binary; a timeout; exact argv; stdout with a trailing newline; stdout of another `.desktop`.

2. **Channels.** Two `registerInternalHandler` actions, `default-pdf-viewer:get-status` and `default-pdf-viewer:make-default`, sit beside the browser pair in `register-settings-ipc.js`. They ignore every argument. They are **not gated by the reveal gate**, per DD6: one fixed command, no secret, no page input. Say so in a comment, citing DD6.
   - Table rows go 214 → 216, under the `internal` class. Update `EXPECTED_CHANNELS`, `EXPECTED_CLASS_COUNTS.internal` and CLAUDE.md's count together.
   - Construction in `main.js` sits beside `createDefaultBrowser` (`:2285`), with `execFile` from `node:child_process` injected there. **`defaultPdfViewer` is a REQUIRED dependency of `registerSettingsIpc`**, as `defaultBrowser` is: the registrar throws at registration without it. Every test that constructs the registrar gains the dependency.
   - `EXPECTED_CLASS_COUNTS.internal` goes 78 → 80 (`ipc-gate-invariant.test.js:63`). Fix the stale "74 internal" comment at `:58` while there.
   - Do not pass a custom `env` to `execFile`: `xdg-mime` needs the session's `XDG_*` variables and `DISPLAY`. `xdg-utils` is in electron-builder's default deb `Depends`; ENOENT (sandboxed or stripped PATH) is handled as `isDefault: null`, and unit tests cover ENOENT separately from a non-zero exit.

3. **Row model** (`default-pdf-viewer-row-model.js`, pure, never throws). Copy:
   - dev: `Available in installed builds only.`
   - appimage: `The AppImage installs no desktop entry, so it cannot be set as the PDF viewer. Use the .deb package.`
   - platform: `Not supported on this platform.`
   - linux default: `PDFs open in Goldfinch.` (button hidden)
   - linux not default: `PDFs open in another app.`
   - linux unknown: `Couldn't read the PDF viewer setting.`
   - win32: `Choose Goldfinch for .pdf under Windows Default apps.` (button `Open Default apps`)
   - darwin: `In Finder, choose a PDF, then File › Get Info › Open with › Goldfinch › Change All.` (button hidden)
   - failure line: `Couldn't make Goldfinch the PDF viewer.`

   Unit tests cover every branch. A drift guard asserts that the win32 button label equals the browser row's.

4. **Settings row and controller.**
   - **Markup.** `settings.html` gains a `<fieldset>` after the Default browser one: legend `Default PDF viewer`, with stable ids `default-pdf-status`, `default-pdf-failure` and `default-pdf-make-default`.
   - **Controller.** It lives in `settings-default-pdf-controller.js`, takes injected deps `{ document, bridge, rowModel }` and imports nothing itself. It renders patch-in-place, coalesces refreshes, and drops stale responses with the issued-counter, as the browser row does. A missing bridge or element is a no-op. It refreshes on load and on `visibilitychange` to visible, so returning from Windows Default apps updates the row.
   - **Wiring.** `settings.js` wires it with a few lines. The browser row's IIFE is not refactored (out of scope).
   - **Routes and lint.** There is a flat route for the controller and the row model on the settings host (`internal-page-map.js:~33` pattern), and an `eslint.config.mjs` module-list entry for the controller (`:~240` pattern). `settings.js` imports the controller as `settings-about-controller.js` is imported (`settings.js:17`). `settings.html` gains a `<script src="default-pdf-viewer-row-model.js" type="module">` tag beside the browser row model's (`:17-18`), per the new-shared-module checklist.
   - Unit-tested against a fake DOM.

5. **Packaging, Linux and macOS.**
   - `package.json` `build.linux.fileAssociations` holds `[{ "ext": "pdf", "name": "PDF Document", "mimeType": "application/pdf" }]`.
   - `build.mac.fileAssociations` holds the same entry plus `"role": "Viewer"` and **`"rank": "Alternate"`**. Without a rank, electron-builder writes `LSHandlerRank: "Default"` (`electronMac.js:~171`, FD-verified), which is a claim rather than an offer. **FD ruling (2026-12-18):** `Alternate`, per the operator's "offer, never take over". The packaging test pins `rank === 'Alternate'`.
   - There is NO top-level `build.fileAssociations` and none under `win` or `nsis`. A packaging test pins both facts, and the absence by key.
   - Design review verified against `node_modules/app-builder-lib`:
     - `platformPackager.js:582-583` concatenates the top-level and own-platform entries;
     - `NsisTarget.js:739-740,756` emits `APP_ASSOCIATE` only for a non-empty `win` list;
     - `LinuxTargetHelper.js:260-272` writes one `MimeType=` list with the protocol handlers.

     Record these in the flight log; re-check only if the installed version changed.

6. **Packaging, Windows** (`build/installer.nsh`).
   - **`customInstall` adds:**
     - the ProgID `Software\Classes\GoldfinchPDF`: its default value and `FriendlyTypeName` `Goldfinch PDF Document`, `DefaultIcon`, and `shell\open\command` = `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"`;
     - `Software\Classes\.pdf\OpenWithProgids` value `GoldfinchPDF` (empty string);
     - `Software\Clients\StartMenuInternet\Goldfinch\Capabilities\FileAssociations` value `.pdf` = `GoldfinchPDF`.
   - **It never writes** `Software\Classes\.pdf`'s own default value, or any `UserChoice`. A test asserts that no `WriteRegStr` targets `Software\Classes\.pdf` with an empty value name. Its regex tolerates quoting and a trailing `\`, and it is neuter-verified.
   - **`customUnInstall`,** inside the existing `${ifNot} ${isUpdated}` (`installer.nsh:43-47`), deletes the `GoldfinchPDF` key (`DeleteRegKey`) and the `OpenWithProgids` value (`DeleteRegValue`). Confirm the structural test (`:74`) sees the new lines. The `Capabilities` subkey goes with the existing `StartMenuInternet\Goldfinch` delete.
   - **Existing tests still pass:** the structural guard (`:74`), the SHELL_CONTEXT check (`:29`) and the `APP_EXECUTABLE_FILENAME` check (`:63`).
   - **New drift guards:**
     - `GoldfinchPDF` is identical across the three writes and the delete;
     - the module's Windows deep link is the shared `WIN_DEFAULT_APPS_URL`.

7. **Real artifacts.**
   - **Linux deb.** Build it (`npx electron-builder --linux deb --publish never`, output to a scratch dir through `--config.directories.output=<scratch>`). Extract it with `dpkg-deb -x` and show:
     - the `.desktop` carries `MimeType=` including `application/pdf` (plus the existing `x-scheme-handler/http(s)`);
     - the shared-mime-info XML the deb ships (`LinuxTargetHelper.js:~125-135`). Record its content and whether it redefines `application/pdf` beyond the `*.pdf` glob the system already has.
   - **AppImage.** The AppImage target also reads these entries and writes the same XML (`AppImageTarget.js:~82,110`). An integration tool may then create a `.desktop` declaring PDFs. That is harmless and is noted in README; the AppImage row copy stays true of the file itself.
   - **Windows NSIS script.** Generate it on Linux if electron-builder can: `--win nsis` produces it, or `DEBUG=electron-builder` shows it. If the build needs wine and can't run here, say so: the check that no `APP_ASSOCIATE` is generated moves to the Windows HAT, and the config-level pin (AC 5) stands.
   - Record the commands and results in the flight log. Nothing goes into the repo tree; delete the scratch output afterward.

8. **Live check** (dev launch, admin + dev-mint, isolated downloads; the operator's standing rules apply).
   - Open `goldfinch://settings`, then:
     - (a) read the new row's DOM: a dev build shows `Available in installed builds only.`, with the button disabled;
     - (b) the Default browser row is unchanged.
   - Also confirm the module's linux branch against scratch XDG dirs. That is a small node script that calls the module with the real `execFile`, with `XDG_CONFIG_HOME`, `XDG_DATA_HOME` AND `XDG_DATA_DIRS` all set to scratch dirs, and `XDG_CURRENT_DESKTOP`/`DE` unset (so `xdg-mime` uses its generic backend, as Leg 1 row 22 measured; record the variables the run saw), plus a scratch `goldfinch.desktop` declaring the type. The fallback answer is desktop-environment dependent, which is why the copy states only the effect. Record:
     - the status before;
     - `makeDefault`;
     - the status after;
     - the scratch `mimeapps.list` contents;
     - `~/.config/mimeapps.list`'s hash unchanged before and after. This is a hard rule: the operator's real file is never touched.
   - Record the results in the flight log. Stop only your own processes.

9. **Docs.**
   - **README:** "Make Goldfinch your PDF viewer", per platform.
   - **CLAUDE.md:**
     - a *Default PDF viewer* paragraph beside *Default browser*: the one `execFile` site and its pins, "offer, never take over" on Windows, `fileAssociations` under linux/mac only, the xdg fallback wording;
     - the channel count;
     - the NSIS note that `customUnInstall` deletes only inside `${ifNot} ${isUpdated}`, extended to the PDF keys.
   - **`docs/RELEASING.md`:** one line saying the Windows installer offers PDF opening without taking the default.

10. **Gates on the staged tree** (`git add` first): `timeout 600 npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` all pass. `renderer.js` is untouched, and the evaluate seam stays at 41.

## Verification Steps

- Unit tests, then the neuter-verifications: the `execFile` pin (a second call site, `shell: true`, an argument from a parameter), the no-top-level-`fileAssociations` pin, the never-write-`.pdf`-default pin, and the `GoldfinchPDF` drift guard.
- Then the real-artifact checks (AC 7) and the live check (AC 8).

## Implementation Guidance

1. **The module and its tests:** pure logic, then the source-scan pins.
2. **Channels, table and bridge.**
3. **The row model, then the controller and markup.**
4. **`package.json` and `installer.nsh`, with the packaging tests.**
5. **Docs.**
6. **The artifact build and the live check last**, in `<session-scratch>/f2l5`.

**`xdg-mime` rule.** Only ever run `xdg-mime` with scratch `XDG_CONFIG_HOME` and `XDG_DATA_HOME`. The operator's `~/.config/mimeapps.list` must stay byte-identical; hash it before and after.

## Edge Cases

- **`xdg-mime` missing** (minimal distro): status is unknown, `makeDefault` returns `ok: false`, and the failure line shows.
- **A deb installed but its `.desktop` not yet in the desktop database:** `xdg-mime default` still writes `mimeapps.list`. The status re-read may answer Goldfinch. That is accepted.
- **The operator later chooses another viewer:** the next refresh (load or visibility) shows "PDFs open in another app."
- **A Windows update:** the old uninstaller runs with `${isUpdated}` true and deletes nothing, then `customInstall` rewrites the keys idempotently.
- **Windows "Open with":** the first selection still asks the operator to confirm "Always" (OS behavior). The HAT records it.
- **macOS with `Alternate` rank:** Goldfinch appears under Open with, and Preview stays the default until the operator chooses Change All.
- **An uninstall:** the `.pdf` default is untouched. If Goldfinch was the operator's chosen default, Windows falls back on its own (OS behavior, accepted).

## Files Affected

- **New:**
  - `src/main/default-pdf-viewer.js`
  - `src/shared/default-pdf-viewer-row-model.js`
  - `src/renderer/pages/settings-default-pdf-controller.js`
  - their tests
- **Modified:**
  - `src/main/main.js`
  - `src/main/register-settings-ipc.js`
  - `src/main/ipc-channel-table.js`
  - `src/main/internal-page-map.js`
  - `src/preload/internal-preload.js`
  - `src/renderer/renderer-globals.d.ts`
  - `src/renderer/pages/settings.html`
  - `src/renderer/pages/settings.js`
  - `eslint.config.mjs`
  - `package.json`
  - `build/installer.nsh`
  - `test/unit/ipc-gate-invariant.test.js`
  - `test/unit/default-browser-packaging.test.js`
  - the internal-page route tests
  - `README.md`
  - `CLAUDE.md`
  - `docs/RELEASING.md`

## Citation Audit

Checked 2026-12-18 against the working tree (Legs 1–4 staged):
- `default-browser.js:10,14-66` ✓
- `default-browser-row-model.js` ✓
- `register-settings-ipc.js:168-172` ✓
- `main.js:2285` ✓
- `internal-preload.js:208-218` ✓
- `renderer-globals.d.ts:740-741` ✓
- `settings.html:75-79` ✓
- `settings.js:532` ✓
- `internal-page-map.js:25` ✓
- `ipc-channel-table.js:208-209` ✓
- `package.json:6,61-97` ✓
- `installer.nsh` ✓
- `default-browser-packaging.test.js:29,63,74,92` ✓
- flight-log Leg 1 row 22 ✓

The electron-builder line numbers are DD7's, approximate; AC 5 re-verifies them.

**Design review** (Developer, Sonnet, 2026-12-18): approve with changes. Applied:
- (high) The macOS rank is `Alternate`, not electron-builder's default `Default` (FD-verified, `electronMac.js:~171`; FD ruling).
- (medium) The row model's `settings.html` module tag.
- (medium) `defaultPdfViewer` is a required registrar dependency.
- (medium) The scratch `xdg-mime` check also isolates `XDG_DATA_DIRS` and the desktop-environment variables.
- (medium) The deb's mime XML is checked, and the AppImage integration is noted.
- (medium) ENOENT is tested, with no custom `env`.
- (low) The `customUnInstall` deletes, the `.pdf`-default regex neuter check, the class count 78 → 80, and the Windows "Always" note.

There is no second cycle: the changes are reviewer-supplied specifics and one rank value. Leg 5 → ready.

