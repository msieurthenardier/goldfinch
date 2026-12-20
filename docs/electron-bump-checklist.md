# Electron bump checklist

Every Electron bump (a patch bump included: Chrome's Root Store, the TLS defaults and the PDF viewer ship inside the
binary) runs this list. The worked example is [`squawks/0252-electron-45-8-2.md`](../squawks/0252-electron-45-8-2.md)
(45.6.0 to 45.8.2), whose *Verification* section lists exactly what ran and what each run found.
`node:sqlite` is experimental and rides the Electron build, so the store suite is part of every bump.

## 1. Gates

Run on the staged tree, after `git add`:

- `npm test` (includes the full store suite over `node:sqlite`, and the source-scan pins)
- `npm run typecheck`, `npm run lint`, `npm run format:check`
- `npm audit --audit-level=high` (a finding is fixed by a bump, never by lowering the gate)
- `npm run pack`, then `node scripts/check-fuses.mjs dist/linux-unpacked/goldfinch` (the fuse table is pinned whole)
- `npm run tls-posture` (exit 0 = every endpoint negotiates an ML-KEM hybrid; needs network; not part of `npm test`)

## 2. Live behavior specs

Each runs in Goldfinch dev mode in an isolated scratch profile (`/mission-control:behavior-test <slug>`).

| Spec | Why every bump re-runs it |
|---|---|
| `third-party-cookie-isolation` | Isolation depends on Chromium's `ForceThirdPartyCookieBlockingEnabled` feature name. An unknown `enable-features` name is silently ignored and header stripping is gone, so a bump that drops the feature fails open with no other signal. Also covers the two restart-to-apply restarts. |
| `tls-pq-posture` | Chrome's Root Store and the TLS defaults ship inside the binary. Steps 6 and 8 were stale (not failed) on 45.8.2 because the distrust baseline lost its target; read the run log before calling a step a regression. |
| `local-pdf` | The viewer on an app scheme with `{ standard: true, secure: true }`, host lowercasing of the 192-bit token, and the PDF viewer's behavior in a burner. Also that Chromium's Back/Forward skips a history entry made without user activation (step 8b (f)). Steps 7 and 12 are `[by-eye]` and go to the HAT. |
| `web-compat-pdf` | The in-tab PDF open and the download policy rest on the measured premises in section 3. |

Also re-run any spec that exercises a premise in section 3 whose "last measured" is older than the bump.

## 3. Measured premises

Each note stays where it lives; this table is the index. "Last measured" is the Electron version of the note as written
(not re-confirmed unless the row says so); a bump that re-measures a premise updates the note in place and this column.

| Premise | Relied on at | Where the note lives | How to re-measure | Last measured |
|---|---|---|---|---|
| `enable-features` accepts `ForceThirdPartyCookieBlockingEnabled` (an unknown name is ignored) | `main.js` startup block; `shields-startup.js`; `third-party-cookies.js` `decideStartup` | `docs/architecture.md` *Cross-cutting facts*; `docs/RELEASING.md` | `third-party-cookie-isolation` spec | 45.8.2, 2026-12-19 (squawk 0252) |
| Negotiated TLS key exchange is an ML-KEM hybrid; Root Store contents | `scripts/tls-posture-probe.mjs`; `docs/post-quantum.md` | `docs/post-quantum.md` *TLS key exchange* | `npm run tls-posture` + `tls-pq-posture` spec; update the stamp | 45.8.2 / Chromium 156.0.8078.159, 2026-12-19 |
| `will-prevent-unload`: no listener cancels the navigation silently; `preventDefault` proceeds; the listener runs before `did-stop-loading` | `guest-wiring.js` listener; `unload-guard.js` | `docs/architecture.md` *Navigation and `beforeunload`*; `docs/local-pdf.md` (silent cancel, measured on 45.8.2) | `beforeunload-navigation` spec; `GOLDFINCH_UNLOAD_TRACE=1` | 45.8.2 |
| PDF viewer extension id | `guest-wiring.js` `PDF_VIEWER_EXTENSION_ID` | `docs/architecture.md` *PDF-viewer carve-out*; `docs/local-pdf.md` | `web-compat-pdf` and `local-pdf` specs; compare the id in the viewer's `chrome-extension:` URL | 45.8.2 (squawk 0252) |
| `will-download` `hasUserGesture` / `getInitiatorOrigin` / `getURLChain` for new tabs, popups, history-back and reload; `Content-Disposition` rewrite honoured by the viewer | `register-download-ipc.js`; `pdf-open-policy.js`; `session-runtime.js` `onHeadersReceived` | `docs/download-policy.md` | `web-compat-pdf` spec; `GOLDFINCH_DOWNLOAD_TRACE=1` | 45.8.2 (squawk 0252) |
| `goldfinch-file:` scheme with `{ standard, secure }` lowercases its host; custom-scheme responses bypass `onHeadersReceived` | `local-pdf-*.js`; `registerSchemesAsPrivileged` | `docs/local-pdf.md` | `local-pdf` spec | 45.8.2 (squawk 0252) |
| Chromium's Back / Forward skips a history entry made without user activation, so the chrome's Back can land more than one entry away; `rearmFor` re-arms every earlier / later entry for that reason | `local-pdf-tab.js` `rearmFor` (called from `register-tab-ipc.js` `runNavigateVerb`, `goBack` / `goForward`) | `src/main/local-pdf-tab.js` (comment above `rearmFor`); `docs/local-pdf.md` | `local-pdf` spec step 8b (f): `pushState` with no click, one chrome `#back`, expect the PDF | 45.8.2 (squawk 0247) |
| `node:sqlite` (experimental) behaviour: schema, FTS5, numbered placeholders | `app-db.js`; `history-store.js`; `bookmarks-store.js` | `docs/architecture.md` *Persistence* | `npm test` store suite | every bump (45.8.2) |
| `forcefullyCrashRenderer()` reports `'crashed'` on Linux (so kill-and-reload gates on `entry.killRequested`, never `reason`) | `guest-wiring.js` crash/hang handling | `docs/architecture.md` *Crash/hang* | SIGSTOP a guest, kill it from the hang notice, SIGCONT, read the recorded `reason` | 45.3.2, 2026-11-14 |
| Sandboxed guest and SIGSEGV / SIGABRT / SIGKILL; a dev launch passes `--no-sandbox` which changes the result; the chrome crash registers after about 15 s | crash handling; `crash-and-hang-surfaces` spec | `docs/architecture.md` *Crash/hang* | `crash-and-hang-surfaces` spec, launched without `--no-sandbox` | guest 45.3.2; chrome case 44 only (not re-measured on 45) |
| The guest preload's IPC object is reachable by a page (the known probe) | main-side caller classes (`ipc-gate.js`); the `guest-ipc-refusal` spec | `docs/architecture.md` *Every main-process IPC channel…* and *Web guests*; `docs/vault.md`; `docs/dev-testing.md` | the known probe in `guest-ipc-refusal` / `vault-gesture-trust` fixtures. Not reached on 45.3.2, not proven closed: the main-side class stays the boundary either way | reachable 44.10.0; not reached 45.3.2 |
| `clipboard.readText()` / `writeText()` are Promises; the quit-time read may not finish before exit | `secret-clipboard.js` | `docs/vault.md` *Clipboard and file modes* | read the type of both calls; run the clipboard clear at quit | 45 (WSLg/Wayland) |
| `net.fetch` honours `credentials:'omit'`, `redirect:'error'`, `cache:'no-store'` and the fixed `User-Agent` | `update-check.js` | `docs/updates.md` *Implementation reference* | the `update-notice` behavior spec fixture server (`tests/behavior/fixtures/update-check/server.cjs`) | 45.3.3 |
| `sendInputEvent`: the `input-event` and `before-input-event` listeners run synchronously inside the call (the 50 ms trailing allowance is a margin); the default application menu binds chords that never reach the guest handler | `automation/input.js` `withInjection`; `injected-input.js`; `guest-wiring.js` | `docs/mcp-automation.md` *Injected input* | inject a click and a chord, time the listeners | 45.3.2 |
| Electron grants every permission when no handler is installed (notifications, geolocation, camera, microphone, `window-management` on a `goldfinch://` page) | `session-runtime.js` `onSessionCreated` internal branch | `docs/architecture.md` *Permissions* | read `navigator.permissions.query` on an internal page | recorded in Mission 23 Flight 2 (version not stated) |
| Launch switches: `app.commandLine.removeSwitch` before `ready` stops the effect; `--js-flags` removal reaches renderers but not main; `--load-extension` is ignored | `launch-switches.js` | `docs/RELEASING.md` *Launch switches*; `docs/architecture.md` | packaged Linux build, per switch | packaged Linux build (version not stated) |
| A top-level `await app.whenReady()` in an `.mjs` main script hangs | `scripts/tls-posture-probe.mjs` | `docs/dev-testing.md` | run the probe with the await form | 45.4.1 |
| `xdg-mime query default application/pdf` answers `goldfinch.desktop` from the desktop-entry fallback | `default-pdf-viewer.js` | `docs/local-pdf.md` | `xdg-mime query default application/pdf` before choosing | Mission 26 Flight 2 (version not stated) |

## 4. Docs to re-stamp

- `docs/post-quantum.md`: the *Measured on Electron X / Chromium Y* stamp under *TLS key exchange*, and any row you re-read.
- Any note in section 3 you re-measured: change its version and date in place, and the "Last measured" cell here.

## 5. Record

Log the bump as a squawk the way 0252 does: installed Electron and Chromium versions, gate results, one line per live
spec with its run log path, and any stale step called out as stale rather than failed.
